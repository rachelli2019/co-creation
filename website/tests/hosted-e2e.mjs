// Explicit opt-in end-to-end test against a REAL deployment (real gpt-6.2-sol calls, real Supabase).
// Deploy with STUDY_MODE=test, STUDY_TEST_OPEN_ENTRY=true, STUDY_ASSIGNMENT=balanced, then run:
//   TEST_STUDY_URL=https://<deployment>.vercel.app node tests/hosted-e2e.mjs
// Creates synthetic sessions labeled data_kind 'test' (prolific_id TEST-...). Never touches participant sessions.
// Live Prolific study: PROLIFIC=true TEST_STUDY_URL=https://creative-writing-study.vercel.app node tests/hosted-e2e.mjs
//   uses researcher test PIDs (ffffffff...), lets the server assign conditions, and checks they stay out of 'main'.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {database} from '../server/study-auth.mjs';
// Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from .env.local (no vite needed) unless already in the environment.
const fileEnv=existsSync('.env.local')?Object.fromEntries(readFileSync('.env.local','utf8').split('\n').filter(l=>/^[A-Z_]+=/.test(l)).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1).replace(/^"|"$/g,'')])):{};
const env={...fileEnv,...process.env};
const base=process.env.TEST_STUDY_URL?.replace(/\/$/,'');
assert.ok(base?.startsWith('https://'),'Set TEST_STUDY_URL to a test-mode deployment');
const only=process.env.CONDITIONS?.split(',');
const MODEL='gpt-6.2-sol';
const PROLIFIC=process.env.PROLIFIC==='true';
const hex=n=>[...crypto.getRandomValues(new Uint8Array(n/2))].map(b=>b.toString(16).padStart(2,'0')).join('');
const outline=JSON.stringify({quick_ideas:'SYNTHETIC TEST',main_char:'Mira, a lighthouse keeper, and her brother Theo',setting:'A lighthouse during one stormy afternoon',conflict:'The lamp fails as a ship approaches',resolution:'A brass compass helps them find the spare bulb',plot:'Storm; lamp fails; search; repair; ship passes safely'});
let failures=0;
async function rows(path,options){const r=await database(env,path,options);assert.equal(r.ok,true,`Database ${path}: ${r.status}`);return r.json();}
function client(){
 let cookie='',sessionId;
 const headers=()=>({'Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{})});
 const keep=r=>{const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];};
 return {
  get id(){return sessionId;},
  async call(path,body,expected=200){
   const r=await fetch(base+path,{method:'POST',headers:headers(),body:JSON.stringify({...body,...(sessionId?{sessionId}:{})}),signal:AbortSignal.timeout(300000)});
   keep(r);const data=await r.json().catch(()=>({error:`non-JSON ${r.status}`}));
   assert.equal(r.status,expected,`${path} ${body.action}: ${r.status} ${JSON.stringify(data)}`);
   if(data.sessionId)sessionId=data.sessionId;return data;
  },
  async stream(body){
   const started=Date.now();
   const r=await fetch(base+'/api/study',{method:'POST',headers:headers(),body:JSON.stringify({...body,sessionId,stream:true}),signal:AbortSignal.timeout(300000)});
   assert.equal(r.status,200,`stream HTTP ${r.status}`);
   let text='',buffer='',deltas=0,done=null,firstMs=null;
   const dec=new TextDecoder();
   for await(const part of r.body){buffer+=dec.decode(part,{stream:true});let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!line.trim())continue;const e=JSON.parse(line);
    if(e.type==='delta'){deltas++;text+=e.text;firstMs??=Date.now()-started;}else if(e.type==='done')done=e;}}
   assert.ok(done,'stream ended without a done event');
   assert.equal(done.status,200,`streamed chat failed: ${JSON.stringify(done.data)}`);
   return {...done.data,streamedText:text,deltas,firstMs,totalMs:Date.now()-started};
  },
 };
}
async function advance(sessionId,field,seconds){
 const s=(await rows(`sessions?id=eq.${sessionId}&select=test_session,prolific_id`))[0];
 assert.equal(s.test_session,true);assert.ok(/^(TEST-|ffffffff)/.test(s.prolific_id),'refusing to modify a non-test session');
 const u=await rows(`sessions?id=eq.${sessionId}&test_session=eq.true`,{method:'PATCH',body:JSON.stringify({[field]:new Date(Date.now()-seconds*1000).toISOString()})});
 assert.equal(u.length,1);
}
async function step(name,fn){try{await fn();console.log(`  PASS ${name}`);}catch(e){failures++;console.log(`  FAIL ${name}: ${e.message}`);throw e;}}
const access={rough:['rough'],final:['final'],both:['rough','final'],'random-noun':['rough','final']};
async function runCondition(condition){ // in PROLIFIC mode the server assigns the condition
 console.log(`\n== ${condition} ==`);
 const c=client();
 const pid='ffffffff'+hex(16);
 const start=await c.call('/api/study',PROLIFIC?{action:'start',prolificId:pid,prolificSessionId:hex(24)}:{action:'start',condition});
 const sid=c.id;
 const s0=(await rows(`sessions?id=eq.${sid}&select=*`))[0];
 if(PROLIFIC){condition=s0.condition;console.log(`  session ${sid} (${pid}) assigned ${condition}`);
  await step('researcher test PID stored as test data, not main',async()=>{assert.equal(s0.data_kind,'test');assert.equal(s0.test_session,true);assert.equal(s0.prolific_id,pid);assert.ok(s0.prolific_submission_id);});}
 else console.log(`  session ${sid}`);
 await step('start: correct AI access',async()=>{assert.equal(start.aiAccess,condition==='random-noun'?'both':condition);if(!PROLIFIC||process.env.STRICT==='true')assert.equal(start.testSession,true);});
 await step('session stores condition and current model',async()=>{assert.equal(s0.condition,condition);assert.equal(s0.writing_model,MODEL);if(condition==='random-noun'){assert.ok(s0.assigned_noun);assert.ok(s0.writing_system_prompt.includes(s0.assigned_noun));}});
 await c.call('/api/study',{action:'phase',phase:'brainstorm'});
 await c.call('/api/study',{action:'snapshots',items:[{phase:'brainstorm',textbox:'main',text:outline}]});
 await c.call('/api/study',{action:'phase',phase:'rough'});
 let rough='SYNTHETIC rough draft written without AI. Mira and Theo climb the lighthouse in the storm and find the spare bulb with a brass compass.';
 if(access[condition].includes('rough')){
  await step('rough: streamed Sol reply arrives in pieces and is saved',async()=>{
   const r=await c.stream({action:'chat',phase:'rough',message:'Synthetic software test. Write a complete 250-300 word short story from this outline. Return only the story.\n'+outline});
   assert.ok(r.content.length>300,'reply too short');assert.equal(r.streamedText,r.content);assert.ok(r.deltas>3,`only ${r.deltas} stream pieces`);
   assert.ok(r.model.startsWith(MODEL),r.model);assert.equal(r.blocked,false);
   console.log(`    first text after ${r.firstMs} ms, full reply ${r.totalMs} ms, ${r.deltas} pieces`);rough=r.content;
  });
 } else await step('rough: AI correctly refused',async()=>{await c.call('/api/study',{action:'chat',phase:'rough',message:'must be blocked'},403);});
 await c.call('/api/recall',{action:'save_record',kind:'rough_draft',payload:{text:rough,transcript:[],completedAt:new Date().toISOString(),brainstorm:outline}},403);
 await advance(sid,'rough_started_at',301);
 await step('rough draft saves after 5 minutes with 12-minute section',async()=>{await c.call('/api/recall',{action:'save_record',kind:'rough_draft',payload:{text:rough,transcript:[],completedAt:new Date().toISOString(),brainstorm:outline}});
  const rec=(await rows(`study_records?session_id=eq.${sid}&kind=eq.rough_draft&select=payload`))[0];assert.equal(rec.payload.phaseSeconds,720);});
 await c.call('/api/study',{action:'phase',phase:'final'});
 await step('rough-phase AI closed once final starts',async()=>{await c.call('/api/study',{action:'chat',phase:'rough',message:'must be blocked'},403);});
 let finalText=rough;
 if(access[condition].includes('final')){
  await step('final: non-streamed Sol reply uses conversation',async()=>{
   const r=await c.call('/api/study',{action:'chat',phase:'final',message:'Revise this story to 250-300 words and return only the story:\n'+rough});
   assert.ok(r.content.length>300);assert.ok(r.model.startsWith(MODEL));finalText=r.content;});
 } else await step('final: AI correctly refused',async()=>{await c.call('/api/study',{action:'chat',phase:'final',message:'must be blocked'},403);});
 await step('every AI request settled with real token usage within the allowance',async()=>{
  const reqs=await rows(`ai_requests?session_id=eq.${sid}&select=*`);
  assert.equal(reqs.length,access[condition].length);
  for(const q of reqs){assert.ok(q.settled_at,'unsettled');assert.ok(q.input_tokens>0&&q.output_tokens>0,`tokens ${q.input_tokens}/${q.output_tokens}`);assert.ok(q.response);}
 });
 await advance(sid,'final_started_at',301);
 let variant;
 await step('credit wording assigned once and stable',async()=>{variant=(await c.call('/api/study',{action:'credit_variant'})).variant;assert.ok(['unprimed','idea_primed'].includes(variant));assert.equal((await c.call('/api/study',{action:'credit_variant'})).variant,variant);});
 const gen=c.call('/api/recall',{action:'generate',story:finalText});
 await c.call('/api/recall',{action:'save_record',kind:'survey',payload:{version:'26',creditVariant:'tampered',answers:{synthetic:true,credit:50,idea_contribution:2,writing_contribution:3},submittedAt:new Date().toISOString()}});
 let quiz,record;
 await step('quiz: real Sol generation with brainstorm-avoidance prompt v3',async()=>{
  quiz=await gen;assert.equal(quiz.questions.length,5);
  for(const q of quiz.questions){assert.equal(q.choices.length,5);assert.equal(q.choices[4],'None of the above');assert.equal(q.correctIndex,undefined);assert.equal(q.difficulty,undefined);}
  record=(await rows(`recall_generations?session_id=eq.${sid}&select=*`))[0];
  assert.ok(record.model.startsWith(MODEL),record.model);assert.equal(record.promptVersion,'3');assert.equal(record.status,'ready');
  assert.ok(record.questions.every(q=>q.difficulty===undefined));
 });
 const preparing=c.call('/api/recall',{action:'prepare_commitments'});
 await step('idea questions are inaccessible before recall submission',async()=>{
  await c.call('/api/recall',{action:'commitment_questions'},409);
 });
 await step('quiz scoring',async()=>{
  const s=await c.call('/api/recall',{action:'score',id:quiz.id,answers:record.questions.map(q=>q.correctIndex)});
  assert.equal(s.score,5);assert.equal(s.byDifficulty,undefined);
 });
 await step('complete extraction stored, sampled uniformly and idea responses immutable',async()=>{
  assert.deepEqual(await preparing,{status:'ready'});
  const {commitment_extraction:x}=(await rows(`recall_generations?session_id=eq.${sid}&select=commitment_extraction`))[0];
  assert.ok(x.model.startsWith(MODEL));assert.equal(x.requestedModel,MODEL);
  assert.equal(Object.keys(x.commitments).length,6);assert.equal(x.samplingPolicy,'uniform_without_replacement');
  const flat=Object.values(x.commitments).flat();assert.ok(flat.length>=4);
  const ideas=await c.call('/api/recall',{action:'commitment_questions'});
  assert.equal(ideas.status,'ready');assert.equal(ideas.questions.length,4);
  assert.deepEqual(ideas.questions.map(q=>q.id),x.sampledIds);
  assert.equal(new Set(x.sampledIds).size,4);
  for(const q of ideas.questions)assert.equal(q.commitment,flat.find(c=>c.commitment_id===q.id).commitment);
  assert.deepEqual(await c.call('/api/recall',{action:'commitment_questions'}),ideas);
  await c.call('/api/study',{action:'finish'},403);
  const answers=ideas.questions.map(q=>({commitmentId:q.id,response:'human_ai'}));
  const response=await c.call('/api/recall',{action:'submit_commitments',answers});
  assert.deepEqual(response.attribution.answers,answers);
  assert.deepEqual(await c.call('/api/recall',{action:'submit_commitments',answers:answers.map(a=>({...a,response:'ai_ai'}))}),response);
 });
 await step('survey saved with server-assigned credit wording (client value ignored)',async()=>{const r=(await rows(`study_records?session_id=eq.${sid}&kind=eq.survey&select=payload`))[0];assert.equal(r.payload.creditVariant,variant);});
 await step('finish stores submission',async()=>{const f=await c.call('/api/study',{action:'finish',attentionMeta:{synthetic:true}});if(PROLIFIC)assert.ok(f.completionCode,'Prolific ending must show the completion code');const sub=await rows(`submissions?session_id=eq.${sid}&select=final_text,survey_responses`);assert.equal(sub.length,1);assert.equal(sub[0].final_text,finalText);assert.equal(sub[0].survey_responses.commitmentAttribution.answers.length,4);assert.equal(sub[0].survey_responses.quiz.score,5);});
 await step('time used per section saved',async()=>{const s=(await rows(`sessions?id=eq.${sid}&select=section_seconds,brainstorm_started_at,final_submitted_at`))[0];
  assert.ok(s.brainstorm_started_at,'no brainstorm start');assert.ok(s.final_submitted_at,'no final submission time');
  for(const k of ['brainstorm','rough','final'])assert.equal(typeof s.section_seconds?.[k]?.used,'number',`${k} not timed`);
  assert.deepEqual(['brainstorm','rough','final'].map(k=>s.section_seconds[k].allowed),[360,720,720]);
  console.log(`    used (s): ${JSON.stringify(Object.fromEntries(Object.entries(s.section_seconds).map(([k,v])=>[k,v.used])))}`);});
}
async function balancedStart(){
 console.log('\n== balanced assignment (no condition in URL) ==');
 const seen=[];
 for(let i=0;i<4;i++){const c=client();const r=await c.call('/api/study',{action:'start'});const s=(await rows(`sessions?id=eq.${c.id}&select=condition`))[0];seen.push(s.condition);}
 await step(`assigns one of the four conditions (${seen.join(', ')})`,async()=>{for(const x of seen)assert.ok(['rough','final','both','random-noun'].includes(x),x);});
}
const mainBefore=PROLIFIC?(await rows(`sessions?data_kind=eq.main&select=id`)).length:0;
for(const condition of only||['rough','final','both','random-noun']){try{await runCondition(condition);}catch{ /* reported */ }}
if(PROLIFIC)await step('no main-study sessions were created',async()=>{assert.equal((await rows(`sessions?data_kind=eq.main&select=id`)).length,mainBefore);}).catch(()=>{});
else if(process.env.SKIP_BALANCED!=='true'){try{await balancedStart();}catch{}}
await step('database tables deny public reads',async()=>{for(const t of ['sessions','participants','snapshots','submissions','study_records','recall_generations','ai_requests']){const r=await fetch(`${env.SUPABASE_URL}/rest/v1/${t}?select=*`,{headers:{apikey:'sb_publishable_s1yOYaTB8xev-Hb0iXpP9A_ehQu-Oon'}});assert.ok([401,403].includes(r.status),`${t} allowed public reads`);}}).catch(()=>{});
console.log(failures?`\n${failures} check(s) FAILED`:'\nALL CHECKS PASSED');
process.exit(failures?1:0);
