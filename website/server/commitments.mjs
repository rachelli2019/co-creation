import {createHash, randomInt, randomUUID} from 'node:crypto';
import {COMMITMENT_SYSTEM, COMMITMENT_USER} from './commitment-prompts.mjs';

export const COMMITMENT_MODEL = 'gpt-6.2-sol';
export const COMMITMENT_PROMPT_VERSION = createHash('sha256').update(JSON.stringify([COMMITMENT_SYSTEM, COMMITMENT_USER])).digest('hex');
export const FIELDS = ['Central Character', 'Supporting Characters', 'Character Goal or Motivation', 'Obstacle or Source of Tension', 'Setting', 'Plot Trajectory'];
export const RESPONSE_IDS = ['human_human', 'human_ai', 'ai_human', 'ai_ai', 'joint', 'dont_remember'];
export const ATTRIBUTION_VERSION = '1';
export const SAMPLE_SIZE = 4;
const STALE_MS = 75000;
const item = plot => ({type:'object', additionalProperties:false, required:['commitment_id', 'commitment', 'evidence', 'reasoning', ...(plot ? ['order_index'] : [])], properties:{commitment_id:{type:'string'}, commitment:{type:'string'}, evidence:{type:'string'}, reasoning:{type:'string'}, ...(plot ? {order_index:{type:'integer'}} : {})}});
const schema = {type:'object', additionalProperties:false, required:FIELDS, properties:Object.fromEntries(FIELDS.map(field => [field, {type:'array', items:item(field === 'Plot Trajectory')}]))};
export function flattenCommitments(commitments) {
 return FIELDS.flatMap(field => commitments[field].map(c => ({field, ...c})));
}
export function validateCommitments(value) {
 if (!value || Object.keys(value).length !== FIELDS.length || FIELDS.some(field => !Array.isArray(value[field]))) throw new Error('Invalid commitment fields');
 const ids = new Set();
 for (const c of flattenCommitments(value)) {
  if (typeof c.commitment_id !== 'string' || !c.commitment_id.trim() || ids.has(c.commitment_id) || ['commitment','evidence','reasoning'].some(key => typeof c[key] !== 'string' || !c[key].trim()) || (c.field === 'Plot Trajectory' && (!Number.isInteger(c.order_index) || c.order_index < 1))) throw new Error('Invalid or duplicate commitment');
  ids.add(c.commitment_id);
 }
 return value;
}
// Partial Fisher–Yates: every ordered sample of min(SAMPLE_SIZE,n) distinct IDs is equally likely.
export function sampleCommitmentIds(commitments, random = randomInt) {
 const ids = flattenCommitments(commitments).map(c => c.commitment_id);
 const count = Math.min(SAMPLE_SIZE, ids.length);
 for (let i = 0; i < count; i++) {const j = i + random(ids.length - i); [ids[i], ids[j]] = [ids[j], ids[i]];}
 return ids.slice(0,count);
}
export async function extractCommitments(story, env, fetchImpl = fetch) {
 if (!env.OPENAI_API_KEY) throw new Error('Commitment extraction is not configured');
 const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
  method:'POST', signal:AbortSignal.timeout(40000), headers:{'Content-Type':'application/json', Authorization:`Bearer ${env.OPENAI_API_KEY}`},
  body:JSON.stringify({model:COMMITMENT_MODEL, store:false, reasoning_effort:'low', messages:[{role:'system',content:COMMITMENT_SYSTEM},{role:'user',content:COMMITMENT_USER.replace('[FINAL STORY]', () => story)}], response_format:{type:'json_schema',json_schema:{name:'story_commitments',strict:true,schema}}}),
 });
 if (!response.ok) throw new Error(`Commitment provider returned ${response.status}`);
 const data = await response.json(), choice = data.choices?.[0];
 if (choice?.finish_reason !== 'stop' || choice.message?.refusal) throw new Error('Commitment extraction incomplete or refused');
 const commitments = validateCommitments(JSON.parse(choice.message.content));
 return {commitments, model:typeof data.model === 'string' && data.model ? data.model : COMMITMENT_MODEL};
}
export function sampledQuestions(extraction) {
 const byId = new Map(flattenCommitments(extraction.commitments).map(c => [c.commitment_id,c]));
 return extraction.sampledIds.map(id => ({id, commitment:byId.get(id).commitment}));
}
export function mockExtraction() {
 const commitments = Object.fromEntries(FIELDS.map(field => [field, []]));
 commitments['Central Character'] = [{commitment_id:'central_character_1',commitment:'The narrator drives the group to the beach.',evidence:'Preview example.',reasoning:'Preview example.'}];
 commitments['Supporting Characters'] = [{commitment_id:'supporting_characters_1',commitment:'Marcus brings an inflatable flamingo.',evidence:'Preview example.',reasoning:'Preview example.'}];
 commitments['Character Goal or Motivation'] = [{commitment_id:'character_goal_or_motivation_1',commitment:'Lena hopes to find her grandmother’s lost locket.',evidence:'Preview example.',reasoning:'Preview example.'}];
 commitments.Setting = [{commitment_id:'setting_1',commitment:'Most of the story takes place at a beach with dunes and a pier.',evidence:'Preview example.',reasoning:'Preview example.'}];
 return {status:'ready',commitments,sampledIds:flattenCommitments(commitments).map(c=>c.commitment_id),model:'simulated',promptVersion:COMMITMENT_PROMPT_VERSION};
}
const ok = data => ({status:200,data});
const invalid = error => ({status:400,data:{error}});
const stale = x => x?.status === 'pending' && Date.now() - Date.parse(x.startedAt) > STALE_MS;
function publicState(record) {
 if (record.commitment_attribution) return {status:'submitted',attribution:record.commitment_attribution};
 const x = record.commitment_extraction;
 if (x?.status === 'ready') return {status:'ready', questions:sampledQuestions(x)};
 if (x?.status === 'failed' || stale(x)) return {status:'unavailable',reason:x.status === 'failed' ? 'extraction_failed' : 'extraction_timeout'};
 return {status:x?.status === 'pending' ? 'pending' : 'missing'};
}
export function createAttribution(record, body) {
 const state = publicState(record);
 const x = record.commitment_extraction;
 const base = {version:ATTRIBUTION_VERSION, submittedAt:new Date().toISOString(), sampledIds:x?.sampledIds || [], samplingPolicy:'uniform_without_replacement'};
 if (state.status === 'unavailable' || (state.status === 'ready' && !state.questions.length)) {
  if (body.unavailable !== true) throw new Error('No commitment questions are available');
  return {...base,status:'unavailable',reason:state.reason || 'no_commitments',answers:[]};
 }
 if (state.status !== 'ready' || body.unavailable || !Array.isArray(body.answers) || body.answers.length !== state.questions.length || body.answers.some((a,i) => a?.commitmentId !== state.questions[i].id || !RESPONSE_IDS.includes(a.response))) throw new Error('Answer every commitment question');
 return {...base,status:'answered',answers:body.answers.map(a=>({commitmentId:a.commitmentId,response:a.response}))};
}
// Only preparation may run before a saved quiz score; it never returns story details.
export async function commitmentRequest(body, {env, database, extract=extractCommitments}) {
 if (!/^[\da-f-]{36}$/i.test(body.sessionId || '')) return invalid('Invalid session');
 const path = `recall_generations?session_id=eq.${body.sessionId}`;
 async function load() {
  const result = await database(env, `${path}&select=id,story,responses,status,commitment_extraction,commitment_attribution`);
  if (!result.ok) throw new Error('Could not retrieve commitment record');
  return (await result.json())[0];
 }
 let record = await load();
 if (!record || record.status !== 'ready') return {status:409,data:{error:'Your story is still being prepared'}};
 if (body.action === 'prepare_commitments') {
  if (record.commitment_extraction) return ok({status:record.commitment_extraction.status});
  const claim = {status:'pending',attemptId:randomUUID(),startedAt:new Date().toISOString(),promptVersion:COMMITMENT_PROMPT_VERSION,requestedModel:COMMITMENT_MODEL};
  const claimed = await database(env, `${path}&commitment_extraction=is.null`, {method:'PATCH',body:JSON.stringify({commitment_extraction:claim})});
  if (!claimed.ok) throw new Error('Could not claim commitment extraction');
  if (!(await claimed.json()).length) return ok({status:(await load())?.commitment_extraction?.status || 'pending'});
  let result;
  try {
   const extracted = await extract(record.story,env);
   validateCommitments(extracted.commitments);
   result = {...claim,...extracted,status:'ready',sampledIds:sampleCommitmentIds(extracted.commitments),samplingPolicy:'uniform_without_replacement',systemPrompt:COMMITMENT_SYSTEM,userPromptTemplate:COMMITMENT_USER,completedAt:new Date().toISOString()};
  } catch (error) {
   console.error('Commitment extraction failed:',error.message);
   result = {...claim,status:'failed',reason:'extraction_failed',completedAt:new Date().toISOString()};
  }
  const saved = await database(env, `${path}&commitment_extraction->>attemptId=eq.${claim.attemptId}`, {method:'PATCH',body:JSON.stringify({commitment_extraction:result})});
  if (!saved.ok || !(await saved.json()).length) throw new Error('Could not save commitment extraction');
  return ok({status:result.status});
 }
 if (!record.responses) return {status:409,data:{error:'Submit the recall quiz first'}};
 if (body.action === 'commitment_questions') return ok(publicState(record));
 if (record.commitment_attribution) return ok({attribution:record.commitment_attribution});
 let attribution;
 try {attribution=createAttribution(record,body);} catch(error) {return invalid(error.message);}
 const saved = await database(env, `${path}&commitment_attribution=is.null`, {method:'PATCH',body:JSON.stringify({commitment_attribution:attribution})});
 if (!saved.ok) throw new Error('Could not save commitment responses');
 if (!(await saved.json()).length) attribution=(await load())?.commitment_attribution;
 if (!attribution) throw new Error('Could not confirm saved commitment responses');
 return ok({attribution});
}
