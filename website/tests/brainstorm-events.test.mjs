import test from 'node:test';
import assert from 'node:assert/strict';
import {issueSession} from '../server/study-auth.mjs';
import {studyRequest} from '../server/study.mjs';

const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',LOGGING_SUPABASE_URL:'https://logging.invalid',LOGGING_SUPABASE_SECRET_KEY:'sb_secret_test',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test'};
const id='12345678-1234-1234-1234-123456789abc';
const fields=['quick_ideas','main_char','setting','conflict','resolution','plot'];
const event=(target,sequence,phase='brainstorm')=>({event_id:crypto.randomUUID(),stream_id:id,sequence,client_at:new Date().toISOString(),elapsed_ms:sequence,phase,version:2,type:'edit',target,payload:{start:0,inserted:'a',deleted:'',inputType:'insertText'}});

test('brainstorm events persist for each field alongside existing writing events',async t=>{
 const stored=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(options.method==='POST') {stored.push(...JSON.parse(options.body));return Response.json([]);}
  return Response.json([{id,expires_at:new Date(Date.now()+60000).toISOString()}]);
 });
 const items=[...fields.map((field,i)=>event(field,i+1)),event('page',7),event('draft',8,'rough'),event('chat',9,'final')];
 const result=await studyRequest({action:'events',sessionId:id,items},{env,cookie:`study_session=${issueSession(id,env)}`});
 assert.equal(result.status,200);
 assert.equal(stored.length,items.length);
 for(const [i,row] of stored.entries()) {
  assert.equal(row.session_id,id);
  assert.equal(row.target,items[i].target);
  assert.equal(row.phase,items[i].phase);
  assert.deepEqual(row.payload,items[i].payload);
 }
});

test('logging rejects unrelated fields, phase/field mismatches and unauthenticated writes',async t=>{
 let writes=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(options.method==='POST')writes++;
  return Response.json([{id,expires_at:new Date(Date.now()+60000).toISOString()}]);
 });
 const cookie=`study_session=${issueSession(id,env)}`;
 for(const item of [event('email',1),event('draft',1),event('quick_ideas',1,'rough'),event('quick_ideas',1,'survey')]) {
  assert.equal((await studyRequest({action:'events',sessionId:id,items:[item]},{env,cookie})).status,400);
 }
 assert.equal((await studyRequest({action:'events',sessionId:id,items:[event('plot',1)]},{env})).status,403);
 assert.equal(writes,0);
});
