import test from 'node:test';
import assert from 'node:assert/strict';
import {logInteraction,flushInteractions,textEdit} from '../src/interactionLog.ts';
import {studyRequest} from '../server/study.mjs';
import {issueSession} from '../server/study-auth.mjs';
const session='12345678-1234-1234-1234-123456789abc';
const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',SUPABASE_URL:'https://main.invalid',SUPABASE_SERVICE_ROLE_KEY:'main',LOGGING_SUPABASE_URL:'https://logs.invalid',LOGGING_SUPABASE_SECRET_KEY:'sb_secret_test'};
const item=()=>({event_id:crypto.randomUUID(),stream_id:crypto.randomUUID(),sequence:1,client_at:new Date().toISOString(),elapsed_ms:1,version:2,phase:'rough',type:'edit',target:'draft',payload:textEdit('abc','abXc')});
const cookie=`study_session=${issueSession(session,env)}`;
test('logging uses a main read then only a logging write; no JWT header for secret keys',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{calls.push({url,opts});return opts.method==='POST'?new Response(null,{status:201}):Response.json([{id:session,expires_at:new Date(Date.now()+60000).toISOString()}]);});
 const result=await studyRequest({action:'events',sessionId:session,items:[item()]},{env,cookie});
 assert.equal(result.status,200);assert.equal(calls.length,2);assert.match(calls[0].url,/main.invalid/);assert.match(calls[1].url,/logs.invalid/);assert.equal(calls[1].opts.headers.Authorization,undefined);
 assert.equal(JSON.parse(calls[1].opts.body)[0].session_id,session);
});
test('missing configuration, disabled collection and invalid authorization never write',async t=>{
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected');});
 const body={action:'events',items:[item()]};
 assert.equal((await studyRequest(body,{env:{...env,LOGGING_SUPABASE_URL:''},cookie})).status,503);
 assert.equal((await studyRequest(body,{env:{...env,LOGGING_SUPABASE_URL:env.SUPABASE_URL},cookie})).status,503);
 assert.equal((await studyRequest(body,{env:{...env,INTERACTION_LOGGING_ENABLED:'false'},cookie})).data.disabled,true);
 assert.equal((await studyRequest(body,{env,cookie:''})).status,403);assert.equal(calls,0);
});
test('failed logging does not redirect writes; essential phase still uses main database',async t=>{
 const writes=[];t.mock.method(globalThis,'fetch',async(url,opts)=>{
 if(!opts.method)return Response.json([{id:session,expires_at:new Date(Date.now()+60000).toISOString()}]);
 writes.push(url);return url.includes('logs.invalid')?new Response(null,{status:503}):Response.json([{rough_started_at:'now'}]);
 });
 assert.equal((await studyRequest({action:'events',items:[item()]},{env,cookie})).status,503);
 assert.equal((await studyRequest({action:'phase',phase:'rough'},{env,cookie})).status,200);
 assert.equal(writes.length,2);assert.match(writes[0],/logs.invalid/);assert.match(writes[1],/main.invalid/);
});
test('uploader preserves edits, joins concurrent triggers, retries same IDs after backoff',async t=>{
 let now=100000; t.mock.method(Date,'now',()=>now);
 const id=crypto.randomUUID();const batches=[];let release;
 t.mock.method(globalThis,'fetch',async(_,opts)=>{batches.push(JSON.parse(opts.body));if(batches.length===1)return new Promise(r=>{release=r;});return Response.json({saved:true});});
 logInteraction(id,'rough','keydown','draft',{key:'a'});
 logInteraction(id,'rough','edit','draft',textEdit('a','ab'));
 const first=flushInteractions(id);const joined=flushInteractions(id);
 assert.equal(batches.length,1);assert.equal(batches[0].items.length,1);
 logInteraction(id,'rough','edit','draft',textEdit('ab','abc'));
 release(new Response(null,{status:503}));await Promise.all([first,joined]);
 await flushInteractions(id);assert.equal(batches.length,1);
 now+=61000;await flushInteractions(id);
 assert.equal(batches[1].items[0].event_id,batches[0].items[0].event_id);assert.equal(batches[1].items.length,2);
 now+=16000;await flushInteractions(id);assert.equal(batches.length,2);
});
test('overflow and oversized text remain explicit; batch is bounded',async t=>{
 const id=crypto.randomUUID();let batch;
 t.mock.method(globalThis,'fetch',async(_,opts)=>{batch=JSON.parse(opts.body);return Response.json({saved:true});});
 for(let i=0;i<2005;i++)logInteraction(id,'rough','edit','draft',{inserted:'a',deleted:'',start:i});
 await flushInteractions(id);assert.equal(batch.items.length,100);assert.equal(batch.droppedEvents,5);assert.ok(Buffer.byteLength(JSON.stringify(batch))<220000);
 const large=crypto.randomUUID();logInteraction(large,'rough','edit','draft',textEdit('','x'.repeat(50000)));await flushInteractions(large);
 assert.equal(batch.items[0].payload.textOmitted,true);assert.equal(batch.items[0].payload.insertedLength,50000);assert.equal(batch.items[0].payload.inserted,undefined);
});
test('a hanging logging write does not hold up a separate essential save',async t=>{
 let release; t.mock.method(globalThis,'fetch',async(url,opts)=>{
 if(!opts.method)return Response.json([{id:session,expires_at:new Date(Date.now()+60000).toISOString()}]);
 if(url.includes('logs.invalid'))return new Promise(r=>{release=r;});
 return Response.json([{rough_started_at:'saved'}]);
 });
 const logging=studyRequest({action:'events',items:[item()]},{env,cookie});
 await new Promise(r=>setImmediate(r));assert.ok(release);
 const essential=await studyRequest({action:'phase',phase:'rough'},{env,cookie});
 assert.equal(essential.status,200);assert.equal(essential.data.startedAt,'saved');
 release(new Response(null,{status:503}));assert.equal((await logging).status,503);
});
test('malformed, physical-key and excessive batches are rejected before database reads',async t=>{
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected');});
 for(const items of [[{...item(),type:'keydown'}],Array.from({length:101},item),[{...item(),payload:{inserted:'x'.repeat(32001)}}]]) {
 assert.equal((await studyRequest({action:'events',items},{env,cookie})).status,400);
 }
 assert.equal(calls,0);
});
