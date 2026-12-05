import test from 'node:test';
import assert from 'node:assert/strict';
import {studyRequest,balancedCondition,MAIN_CONDITIONS} from '../server/study.mjs';
const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test'};
const mockCounts=(t,list,seen)=>t.mock.method(globalThis,'fetch',async url=>{seen&&seen.push(decodeURIComponent(url));return Response.json(list.map(condition=>({condition})));});
test('balanced assignment picks the least-filled condition, counting finished or active main sessions',async t=>{
 const seen=[]; mockCounts(t,['rough','final','final','both','random-noun','random-noun','both','final'],seen);
 assert.equal(await balancedCondition(env,'main'),'rough');
 assert.match(seen[0],/data_kind=eq\.main/); assert.match(seen[0],/condition=in\.\(rough,final,both,random-noun\)/);
 assert.match(seen[0],/or=\(finished_at\.not\.is\.null,and\(revoked\.is\.false,expires_at\.gt\./);
});
test('ties are broken randomly across all tied conditions',async t=>{
 const seen=new Set(); for(let i=0;i<200;i++){t.mock.restoreAll();mockCounts(t,[]);seen.add(await balancedCondition(env,'main'));}
 assert.deepEqual([...seen].sort(),[...MAIN_CONDITIONS].sort());
});
test('simulated 200 sequential participants end up exactly 50 per condition',async t=>{
 const taken=[]; t.mock.method(globalThis,'fetch',async()=>Response.json(taken.map(condition=>({condition}))));
 for(let i=0;i<200;i++) taken.push(await balancedCondition(env,'main'));
 for(const c of MAIN_CONDITIONS) assert.equal(taken.filter(x=>x===c).length,50);
});
test('a Prolific participant (PID + SESSION_ID from the URL) is enrolled in a balanced condition and URL conditions are refused',async t=>{
 const settings={...env,STUDY_MODE:'prolific',STUDY_ENROLLMENT_OPEN:'true',PROLIFIC_COMPLETION_CODE:'CM7UW8YB',STUDY_CONDITION:'both'};
 const body={action:'start',prolificId:'a'.repeat(24),prolificSessionId:'b'.repeat(24)};
 let created;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.ok(!url.startsWith('https://api.prolific.com/'),'must not call Prolific');
  if(url.includes('condition=in.'))return Response.json([{condition:'rough'},{condition:'final'},{condition:'both'}]);
  if(url.includes('/rpc/enroll_random_noun_v2')){const p=JSON.parse(options.body);created={condition:'random-noun',pool:p.p_pool,kind:p.p_kind};return Response.json([{assigned_noun:'tile'}]);}
  if(options.method==='POST'&&url.includes('/sessions')){created=JSON.parse(options.body);return Response.json([created]);}
  return Response.json([]);
 });
 const r=await studyRequest(body,{env:settings});
 assert.equal(r.status,200); assert.equal(created.condition,'random-noun'); assert.equal(created.kind,'main'); assert.equal(created.pool,'main');
 assert.equal((await studyRequest({...body,condition:'rough'},{env:settings})).status,403);
});

test('Prolific access: PID + SESSION_ID required, lost cookies resume the same session, finished participants get their code back',async t=>{
 const settings={...env,STUDY_MODE:'prolific',STUDY_ENROLLMENT_OPEN:'true',PROLIFIC_COMPLETION_CODE:'CM7UW8YB'};
 const pid='a'.repeat(24);
 const stored={id:'11111111-1111-4111-8111-111111111111',prolific_id:pid,group_key:'AI-DIV',ai_access:'final',condition:'final',data_kind:'main',test_session:false,revoked:false,finished_at:null,expires_at:new Date(Date.now()-1000).toISOString()};
 let sessions=[],posts=0,patched=null;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.ok(!url.startsWith('https://api.prolific.com/'));
  if(url.includes('condition=in.'))return Response.json([]);
  if(url.includes('/rpc/enroll_random_noun_v2')){posts++;return Response.json([{assigned_noun:'tile'}]);}
  if(url.includes(`prolific_id=eq.${pid}`))return Response.json(sessions);
  if(options.method==='PATCH'){patched=JSON.parse(options.body);return Response.json([]);}
  if(options.method==='POST'){posts++;return Response.json([JSON.parse(options.body)]);}
  return Response.json([]);
 });
 // Missing SESSION_ID is refused; with it, the first visit enrolls.
 assert.equal((await studyRequest({action:'start',prolificId:pid},{env:settings})).status,403);
 const first=await studyRequest({action:'start',prolificId:pid,prolificSessionId:'b'.repeat(24)},{env:settings});
 assert.equal(first.status,200);assert.ok(posts>0);
 // Lost cookie: the same PID resumes its (even expired) unfinished session instead of being refused.
 sessions=[stored];posts=0;
 const again=await studyRequest({action:'start',prolificId:pid,prolificSessionId:'b'.repeat(24)},{env:settings});
 assert.equal(again.status,200);assert.equal(again.data.sessionId,stored.id);assert.ok(again.cookie);assert.equal(posts,0);
 assert.ok(Date.parse(patched.expires_at)>Date.now());
 // Finished: returns the completion code so the participant can still get credit.
 sessions=[{...stored,finished_at:new Date().toISOString()}];
 const done=await studyRequest({action:'start',prolificId:pid,prolificSessionId:'b'.repeat(24)},{env:settings});
 assert.equal(done.data.completed,true);assert.equal(done.data.completionCode,'CM7UW8YB');
 // Banned stays banned; malformed PID is refused.
 sessions=[{...stored,revoked:true}];
 assert.equal((await studyRequest({action:'start',prolificId:pid,prolificSessionId:'b'.repeat(24)},{env:settings})).status,403);
 assert.equal((await studyRequest({action:'start',prolificId:'{{%PROLIFIC_PID%}}',prolificSessionId:'b'.repeat(24)},{env:settings})).status,403);
});

test('researcher test PIDs (ffffffff...) on the live Prolific study are labeled test and never touch the main quotas',async t=>{
 const settings={...env,STUDY_MODE:'prolific',STUDY_ENROLLMENT_OPEN:'true',PROLIFIC_COMPLETION_CODE:'CM7UW8YB'};
 const urls=[];let created;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  urls.push(decodeURIComponent(url));
  if(url.includes('condition=in.'))return Response.json([]);
  if(url.includes('/rpc/enroll_random_noun_v2')){const p=JSON.parse(options.body);created={kind:p.p_kind,test:p.p_test,pool:p.p_pool};return Response.json([{assigned_noun:'tile'}]);}
  if(options.method==='POST'&&url.includes('/sessions')){const b=JSON.parse(options.body);created={kind:b.data_kind,test:b.test_session};return Response.json([b]);}
  return Response.json([]);
 });
 const r=await studyRequest({action:'start',prolificId:'ffffffff'+'0'.repeat(16),prolificSessionId:'b'.repeat(24)},{env:settings});
 assert.equal(r.status,200);assert.equal(created.kind,'test');assert.equal(created.test,true);if(created.pool)assert.equal(created.pool,'test');
 assert.ok(urls.some(u=>u.includes('condition=in.')&&u.includes('data_kind=eq.test')));
 assert.ok(!urls.some(u=>u.includes('data_kind=eq.main')));
 // A real-looking PID still enrolls as main.
 urls.length=0;await studyRequest({action:'start',prolificId:'6'+'a'.repeat(23),prolificSessionId:'b'.repeat(24)},{env:settings});
 assert.equal(created.kind,'main');assert.equal(created.test,false);
});
