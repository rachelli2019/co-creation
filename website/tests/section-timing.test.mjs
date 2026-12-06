import test from 'node:test';
import assert from 'node:assert/strict';
import {sectionSeconds,studyRequest} from '../server/study.mjs';
import {issueSession} from '../server/study-auth.mjs';
test('section timing reports seconds used vs allowed and tolerates missing timestamps',()=>{
 const at=s=>new Date(Date.UTC(2026,11,6,12,0,s)).toISOString();
 const session={brainstorm_started_at:at(0),rough_started_at:at(300),final_started_at:at(1100),final_submitted_at:at(1800)};
 assert.deepEqual(sectionSeconds(session,{payload:{completedAt:at(1000)}}),{brainstorm:{used:300,allowed:360},rough:{used:700,allowed:720},final:{used:700,allowed:720}});
 assert.equal(sectionSeconds({rough_started_at:at(0)},null).brainstorm.used,null);
});
test('brainstorm start is recorded once through the phase action',async t=>{
 const env={STUDY_SESSION_SECRET:'test-secret-at-least-thirty-two-characters',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test'};
 const id='12345678-1234-1234-1234-123456789abc';let patch,url;
 t.mock.method(globalThis,'fetch',async(u,o={})=>{if(o.method==='PATCH'){patch=JSON.parse(o.body);url=decodeURIComponent(u);return Response.json([patch]);}return Response.json([{id,expires_at:new Date(Date.now()+60000).toISOString()}]);});
 const r=await studyRequest({action:'phase',phase:'brainstorm'},{env,cookie:`study_session=${issueSession(id,env)}`});
 assert.equal(r.status,200);assert.ok(patch.brainstorm_started_at);assert.match(url,/brainstorm_started_at=is\.null/);
});
