import test from 'node:test';
import assert from 'node:assert/strict';
import {studyRequest,AI_INPUT_ALLOWANCE,AI_OUTPUT_ALLOWANCE} from '../server/study.mjs';
import {issueSession} from '../server/study-auth.mjs';
const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test',STUDY_MODE:'test',STUDY_DATA_KIND:'pilot',OPENAI_API_KEY:'test'};
const id='12345678-1234-1234-1234-123456789abc', other='22345678-1234-1234-1234-123456789abc';
const session={id,prolific_id:'LAB-QA-01',condition:'final',ai_access:'both',final_started_at:new Date().toISOString(),expires_at:new Date(Date.now()+7200000).toISOString()};
const cookie=`study_session=${issueSession(id,env)}`;
const old=new Date(Date.now()-3600000).toISOString();
function mock(t,existing,{usage={prompt_tokens:1200,completion_tokens:800},content='A story.',status=200}={}) {
 const calls={model:[],posts:[],patches:[],sessionPatches:[]};
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  if(url.includes('/sessions?')&&options.method==='PATCH'){calls.sessionPatches.push(JSON.parse(options.body));return Response.json([]);}
  if(url.includes('/sessions?'))return Response.json([session,{...session,id:other}]);
  if(url==='https://api.openai.com/v1/chat/completions'){calls.model.push(JSON.parse(options.body));return status===200?Response.json({model:'gpt-6.2-sol',usage,choices:[{message:{content},finish_reason:'stop'}]}):new Response('{}',{status});}
  if(url.includes('/ai_requests')&&options.method==='POST'){calls.posts.push(JSON.parse(options.body));return Response.json([]);}
  if(url.includes('/ai_requests')&&options.method==='PATCH'){calls.patches.push(JSON.parse(options.body));return Response.json([]);}
  if(url.includes('/ai_requests'))return Response.json(existing);
  return Response.json([]);
 });
 return calls;
}
const chat=()=>studyRequest({action:'chat',phase:'final',message:'Write a story.'},{env,cookie});
test('allowance is summed across sessions; reply may use all remaining output; actual usage is saved',async t=>{
 const calls=mock(t,[
  {session_id:other,request_number:1,phase:'rough',prompt:'p',response:'r',input_tokens:50000,output_tokens:30000,settled_at:old,created_at:old},
  {session_id:id,request_number:1,phase:'rough',prompt:'hello',response:'hi',input_tokens:10000,output_tokens:5000,settled_at:old,created_at:old},
  {session_id:id,request_number:2,phase:'rough',prompt:'legacy',response:'unmetered',input_tokens:null,output_tokens:null,settled_at:null,created_at:old},
 ]);
 const r=await chat();
 assert.equal(r.status,200);assert.equal(r.data.content,'A story.');assert.equal(r.data.blocked,false);
 assert.equal(calls.model[0].max_completion_tokens,Math.min(128000,AI_OUTPUT_ALLOWANCE-35000));
 assert.deepEqual(calls.sessionPatches,[{writing_model:'gpt-6.2-sol'}]);
 assert.equal(calls.posts[0].request_number,3);assert.equal(calls.posts[0].output_tokens,AI_OUTPUT_ALLOWANCE-35000);
 assert.equal(calls.patches[0].input_tokens,1200);assert.equal(calls.patches[0].output_tokens,800);assert.ok(calls.patches[0].settled_at);
 assert.equal(r.data.outputRemaining,AI_OUTPUT_ALLOWANCE-35800);assert.equal(r.data.inputRemaining,AI_INPUT_ALLOWANCE-61200);
 // History comes only from this session.
 assert.deepEqual(calls.model[0].messages.slice(1).map(m=>m.content),['hello','hi','legacy','unmetered','Write a story.']);
});
test('exhausted allowance blocks without calling the model; no turn limit below the allowance',async t=>{
 let calls=mock(t,[{session_id:id,request_number:1,phase:'rough',prompt:'p',response:'r',input_tokens:1000,output_tokens:AI_OUTPUT_ALLOWANCE,settled_at:old,created_at:old}]);
 let r=await chat();assert.equal(r.data.blocked,true);assert.equal(calls.model.length,0);assert.equal(calls.posts.length,0);
 t.mock.restoreAll();
 calls=mock(t,Array.from({length:40},(_,i)=>({session_id:id,request_number:i+1,phase:'rough',prompt:'p',response:'r',input_tokens:100,output_tokens:100,settled_at:old,created_at:old})));
 r=await chat();assert.equal(r.data.content,'A story.');assert.equal(calls.posts[0].request_number,41);
});
test('in-flight request blocks a concurrent one; oversized input is refused before reserving',async t=>{
 let calls=mock(t,[{session_id:id,request_number:1,phase:'rough',prompt:'p',response:null,input_tokens:500,output_tokens:90000,settled_at:null,created_at:new Date().toISOString()}]);
 let r=await chat();assert.match(r.data.error,/still processing/);assert.equal(r.data.blocked,undefined);assert.equal(calls.model.length,0);
 t.mock.restoreAll();
 calls=mock(t,[{session_id:id,request_number:1,phase:'rough',prompt:'p',response:'r',input_tokens:AI_INPUT_ALLOWANCE-100,output_tokens:10,settled_at:old,created_at:old}]);
 r=await chat();assert.match(r.data.error,/remaining AI allowance/);assert.equal(calls.posts.length,0);assert.equal(calls.model.length,0);
});
test('provider error refunds the reservation; reply that uses the last output tokens blocks further use',async t=>{
 let calls=mock(t,[],{status:500});
 let r=await chat();assert.equal(r.status,503);assert.deepEqual([calls.patches[0].input_tokens,calls.patches[0].output_tokens],[0,0]);
 t.mock.restoreAll();
 calls=mock(t,[{session_id:id,request_number:1,phase:'rough',prompt:'p',response:'r',input_tokens:100,output_tokens:AI_OUTPUT_ALLOWANCE-500,settled_at:old,created_at:old}],{usage:{prompt_tokens:300,completion_tokens:500}});
 r=await chat();assert.equal(r.data.content,'A story.');assert.equal(r.data.blocked,true);assert.match(r.data.error,/allowance has been used/);
});

test('a fresh participant never asks the model for more than its 128k output limit',async t=>{
 const calls=mock(t,[]);
 assert.equal((await chat()).data.content,'A story.');
 assert.equal(calls.model[0].max_completion_tokens,Math.min(128000,AI_OUTPUT_ALLOWANCE));
 assert.ok(calls.model[0].max_completion_tokens<=128000);
 assert.equal(calls.posts[0].output_tokens,AI_OUTPUT_ALLOWANCE);
});
