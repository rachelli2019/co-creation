import test from 'node:test';
import assert from 'node:assert/strict';
import {studyRequest} from '../server/study.mjs';
import {issueSession} from '../server/study-auth.mjs';
const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test',STUDY_MODE:'test',STUDY_DATA_KIND:'pilot'};
const id='12345678-1234-1234-1234-123456789abc';
function run(t,session,peers){
 const calls={patches:[],peerQuery:null};
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  if(url.includes('credit_variant=not.is.null')){calls.peerQuery=url;return Response.json(peers);}
  if(options.method==='PATCH'){const b=JSON.parse(options.body);calls.patches.push(b);Object.assign(session,b);return Response.json([session]);}
  if(url.includes('/sessions?'))return Response.json([session]);
  return Response.json([]);
 });
 return {calls,req:()=>studyRequest({action:'credit_variant'},{env,cookie:`study_session=${issueSession(id,env)}`})};
}
const base=()=>({id,prolific_id:'LAB-20261120-30',condition:'rough',data_kind:'pilot',expires_at:new Date(Date.now()+3600000).toISOString()});
test('credit wording is a fair coin flip that ignores other participants and is saved to the session',async t=>{
 const counts={unprimed:0,idea_primed:0};
 for(let i=0;i<400;i++){t.mock.restoreAll();const s=base();const {calls,req}=run(t,s,[]);const v=(await req()).data.variant;counts[v]++;
  assert.deepEqual(calls.patches,[{credit_variant:v}]);assert.equal(calls.peerQuery,null);}
 assert.ok(counts.unprimed>140&&counts.idea_primed>140,JSON.stringify(counts));
});
test('assignment is stored once and never changes',async t=>{
 const s={...base(),credit_variant:'unprimed'}; const {calls,req}=run(t,s,[{credit_variant:'unprimed'},{credit_variant:'unprimed'}]);
 assert.equal((await req()).data.variant,'unprimed'); assert.equal(calls.patches.length,0); assert.equal(calls.peerQuery,null);
});
