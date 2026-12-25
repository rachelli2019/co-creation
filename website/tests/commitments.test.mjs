import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COMMITMENT_SYSTEM, COMMITMENT_USER} from '../server/commitment-prompts.mjs';
import {COMMITMENT_MODEL,FIELDS,RESPONSE_IDS,validateCommitments,sampleCommitmentIds,flattenCommitments,extractCommitments,commitmentRequest,mockExtraction} from '../server/commitments.mjs';
import {COMMITMENT_OPTIONS} from '../src/commitmentQuestions.ts';
import {recallRequest} from '../server/recall.mjs';
const sessionId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const data = Object.fromEntries(FIELDS.map((field,i) => [field,[{commitment_id:`idea_${i}`,commitment:`Idea ${i}`,evidence:`Evidence ${i}`,reasoning:'Material',...(field==='Plot Trajectory'?{order_index:1}:{})}]]));
const empty=Object.fromEntries(FIELDS.map(field=>[field,[]]));
const readPrompt = name => readFileSync(new URL(`../../prompts/attribution-method/${name}`,import.meta.url),'utf8');

test('runtime extraction uses the exact canonical method prompts and specified model on the final story alone',async()=>{
 assert.equal(COMMITMENT_SYSTEM,readPrompt('01_commitment_extraction_system.txt'));
 assert.equal(COMMITMENT_USER,readPrompt('01_commitment_extraction_user.txt'));
 const modelConfig=JSON.parse(readPrompt('models.json'));
 assert.equal(COMMITMENT_MODEL,modelConfig.idea_extraction.model);
 const story='A pianist writes $& and [FINAL STORY] in her journal.';
 const result=await extractCommitments(story,{OPENAI_API_KEY:'test'},async(url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/chat/completions');
  const request=JSON.parse(options.body);
  assert.equal(request.model,'gpt-6.2-sol');assert.equal(request.store,false);
  assert.deepEqual(request.messages,[{role:'system',content:COMMITMENT_SYSTEM},{role:'user',content:COMMITMENT_USER.replace('[FINAL STORY]',()=>story)}]);
  assert.deepEqual(request.response_format.json_schema.schema.required,FIELDS);
  return Response.json({model:'gpt-6.2-sol-snapshot',choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]});
 });
 assert.equal(result.model,'gpt-6.2-sol-snapshot');assert.deepEqual(result.commitments,data);
 assert.deepEqual(COMMITMENT_OPTIONS.map(o=>o.id),RESPONSE_IDS);
});

test('sampling is uniform over ordered samples of four and preserves original stable IDs',()=>{
 const counts=new Map();
 for(let a=0;a<6;a++)for(let b=0;b<5;b++)for(let c=0;c<4;c++)for(let d=0;d<3;d++){
  const draws=[a,b,c,d];const ids=sampleCommitmentIds(data,()=>draws.shift());
  assert.equal(new Set(ids).size,4);const key=ids.join(',');counts.set(key,(counts.get(key)||0)+1);
 }
 assert.equal(counts.size,360);assert.ok([...counts.values()].every(n=>n===1));
 assert.equal(flattenCommitments(data).length,6);
 assert.deepEqual(sampleCommitmentIds(empty),[]);
 const small={...empty,Setting:data.Setting};assert.deepEqual(sampleCommitmentIds(small),['idea_4']);
 const three={...empty,Setting:data.Setting,'Central Character':data['Central Character'],'Supporting Characters':data['Supporting Characters']};assert.deepEqual([...sampleCommitmentIds(three)].sort(),['idea_0','idea_1','idea_4']);
 assert.throws(()=>validateCommitments({...data,Setting:[data['Central Character'][0]]}),/duplicate/);
 assert.throws(()=>validateCommitments({...data,'Plot Trajectory':[ {...data['Plot Trajectory'][0],order_index:0} ]}),/Invalid/);
});

function setup(extract){
 const record={id:sessionId,story:'Immutable final story.',status:'ready',responses:null,commitment_extraction:null,commitment_attribution:null};
 const database=async(env,path,options={})=>{
  if(options.method==='PATCH'){
   if(path.includes('commitment_extraction=is.null') && record.commitment_extraction)return Response.json([]);
   if(path.includes('commitment_attribution=is.null') && record.commitment_attribution)return Response.json([]);
   if(path.includes('commitment_extraction->>attemptId=eq.') && !path.endsWith(record.commitment_extraction.attemptId))return Response.json([]);
   Object.assign(record,JSON.parse(options.body));
  }
  return Response.json([record]);
 };
 return {record,call:(action,body={})=>commitmentRequest({action,sessionId,...body},{env:{},database,extract})};
}

test('extraction is immutable and nonrevealing until the recall score is stored; response retries cannot change data',async()=>{
 let calls=0,release;
 const pending=new Promise(resolve=>{release=resolve;});
 const {record,call}=setup(async story=>{calls++;assert.equal(story,'Immutable final story.');await pending;return {commitments:data,model:'gpt-6.2-sol-snapshot'};});
 const generation=call('prepare_commitments');
 await new Promise(resolve=>setImmediate(resolve));
 try {
  assert.equal(record.commitment_extraction.status,'pending');
  assert.deepEqual((await call('prepare_commitments')).data,{status:'pending'});
  assert.equal((await call('commitment_questions')).status,409);
  assert.equal((await call('submit_commitments',{answers:[]})).status,409);
 } finally {release();}
 assert.deepEqual((await generation).data,{status:'ready'});assert.equal(calls,1);
 assert.deepEqual(record.commitment_extraction.commitments,data);
 assert.equal(record.commitment_extraction.systemPrompt,COMMITMENT_SYSTEM);
 assert.equal(record.commitment_extraction.userPromptTemplate,COMMITMENT_USER);
 assert.equal(record.commitment_extraction.sampledIds.length,4);
 assert.deepEqual((await call('prepare_commitments')).data,{status:'ready'});assert.equal(calls,1);
 assert.equal((await call('commitment_questions')).status,409);
 record.responses={score:4};
 const view=await call('commitment_questions');
 assert.equal(view.data.status,'ready');assert.deepEqual(view.data.questions.map(q=>q.id),record.commitment_extraction.sampledIds);
 assert.ok(view.data.questions.every(q=>Object.keys(q).sort().join(',')==='commitment,id'));
 assert.deepEqual(await call('commitment_questions'),view);
 assert.equal((await call('submit_commitments',{answers:[]})).status,400);
 assert.equal((await call('submit_commitments',{unavailable:true})).status,400);
 const answers=view.data.questions.map(q=>({commitmentId:q.id,response:'human_ai'}));
 assert.equal((await call('submit_commitments',{answers:[...answers].reverse()})).status,400);
 const saved=await call('submit_commitments',{answers});assert.equal(saved.status,200);assert.deepEqual(saved.data.attribution.answers,answers);
 assert.deepEqual(await call('submit_commitments',{answers:answers.map(a=>({...a,response:'ai_ai'}))}),saved);
 assert.deepEqual((await call('commitment_questions')).data,{status:'submitted',attribution:saved.data.attribution});
});

test('failed, stale, and empty extraction cannot block study completion; the unavailable outcome is recorded',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const reason of ['extraction_failed','extraction_timeout','no_commitments']){
  const {record,call}=setup(async()=>{if(reason==='extraction_failed')throw Error('Mock model failure');return {commitments:empty,model:'test'};});
  if(reason==='extraction_timeout')record.commitment_extraction={status:'pending',startedAt:new Date(0).toISOString()};
  else await call('prepare_commitments');
  record.responses={score:3};
  const result=await call('commitment_questions');
  if(reason==='no_commitments')assert.deepEqual(result.data,{status:'ready',questions:[]});
  else assert.equal(result.data.reason,reason);
  const saved=await call('submit_commitments',{unavailable:true});
  assert.equal(saved.status,200);assert.equal(saved.data.attribution.status,'unavailable');assert.equal(saved.data.attribution.reason,reason);
  assert.deepEqual(record.commitment_attribution.answers,[]);
 }
});

test('simulated content is stable across calls',()=>assert.deepEqual(mockExtraction(),mockExtraction()));

test('local preview follows the recall-submit boundary and saves four example responses',async()=>{
 const opts={allowPreview:true,env:{}};
 const call=(action,extra={})=>recallRequest({action,preview:true,...extra},opts);
 const generated=await call('generate',{story:'Local preview story.'});
 const id=generated.data.id;
 assert.equal((await call('prepare_commitments',{id})).data.status,'ready');
 assert.equal((await call('commitment_questions',{id})).status,409);
 assert.equal((await call('score',{id,answers:[2,1,2,1,2]})).data.score,5);
 const result=await call('commitment_questions',{id});
 assert.equal(result.data.questions.length,4);
 assert.equal(result.data.simulated,true);
 const answers=result.data.questions.map(q=>({commitmentId:q.id,response:'dont_remember'}));
 const saved=await call('submit_commitments',{id,answers});
 assert.equal(saved.status,200);
 assert.deepEqual(saved.data.attribution.answers,answers);
 assert.deepEqual((await call('commitment_questions',{id})).data.attribution,saved.data.attribution);
});
