import {randomUUID,randomInt} from 'node:crypto';
import {database, equalSecret, issueSession, requireSession, readSession, COOKIE} from './study-auth.mjs';
import {NOUNS, NOUN_PROMPT, NOUN_PROMPT_VERSION, writingPrompt} from './random-noun.mjs';
// Pilot uses one fixed writing model for every session (including ones enrolled under gpt-6-luna).
export const WRITING_MODEL = 'gpt-6.2-sol';
// Reads an OpenAI chat-completions SSE stream, forwarding text deltas; returns the same shape as a non-streamed response.
async function readChatStream(response,onDelta) {
 const decoder=new TextDecoder(); let buffer='', content='', model=WRITING_MODEL, usage=null, finish=null;
 const handle=line=>{
  if(!line.startsWith('data:'))return; const payload=line.slice(5).trim(); if(!payload||payload==='[DONE]')return;
  const chunk=JSON.parse(payload); if(chunk.model)model=chunk.model; if(chunk.usage)usage=chunk.usage;
  if(chunk.choices?.[0]?.finish_reason)finish=chunk.choices[0].finish_reason;
  const delta=chunk.choices?.[0]?.delta?.content; if(typeof delta==='string'&&delta){content+=delta;onDelta(delta);}
 };
 for await(const part of response.body){buffer+=decoder.decode(part,{stream:true});let i;while((i=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,i).trim());buffer=buffer.slice(i+1);}}
 handle(buffer.trim());
 return {model,usage,choices:[{message:{content},finish_reason:finish}]};
}
const ok = data => ({status:200,data});
// Time used in each section (seconds) vs. time allowed, from server timestamps:
// brainstorm = brainstorm start -> rough start; rough = rough start -> rough draft saved; final = final start -> final story submitted.
export function sectionSeconds(session,rough) {
 const t=x=>x?Date.parse(x):NaN, used=(a,b)=>Number.isFinite(t(a))&&Number.isFinite(t(b))?Math.max(0,Math.round((t(b)-t(a))/1000)):null;
 return {
  brainstorm:{used:used(session.brainstorm_started_at,session.rough_started_at),allowed:360},
  rough:{used:used(session.rough_started_at,rough?.payload?.completedAt||rough?.created_at),allowed:720},
  final:{used:used(session.final_started_at,session.final_submitted_at),allowed:720},
 };
}

// Cost guardrail: cumulative per-participant allowance across phases and sessions.
// Output tokens include hidden reasoning. No turn limit; each reply may use all remaining output.
export const AI_INPUT_ALLOWANCE = 250000, AI_OUTPUT_ALLOWANCE = 150000; // $0.50 + $1.50 = $2.00 at gpt-6.2-sol rates ($2 / $10 per 1M)
export const MODEL_MAX_OUTPUT = 128000; // gpt-6.2-sol rejects larger max_completion_tokens
const EXHAUSTED = 'Your AI allowance has been used. You can keep writing and submit your story.';
const BUSY = 'An earlier AI request is still processing. Please wait a moment and try again.';
async function chatWithAllowance(body,session,env,onDelta) {
 const sessionIds=(await rows(env,`sessions?prolific_id=eq.${encodeURIComponent(session.prolific_id)}&select=id`)).map(x=>x.id);
 if(!sessionIds.includes(session.id))sessionIds.push(session.id);
 const all=await rows(env,`ai_requests?session_id=in.(${sessionIds.join(',')})&select=session_id,request_number,phase,prompt,response,input_tokens,output_tokens,settled_at,created_at&order=created_at.asc`);
 // Unsettled rows stay charged at their reservation (also if a server instance crashed mid-request).
 if(all.some(x=>x.input_tokens!=null&&!x.settled_at&&Date.now()-Date.parse(x.created_at)<600000)) return ok({error:BUSY});
 const inputLeft=AI_INPUT_ALLOWANCE-all.reduce((n,x)=>n+(x.input_tokens||0),0);
 const outputLeft=AI_OUTPUT_ALLOWANCE-all.reduce((n,x)=>n+(x.output_tokens||0),0);
 if(inputLeft<=0||outputLeft<=0) return ok({blocked:true,error:EXHAUSTED});
 const previous=all.filter(x=>x.session_id===session.id).sort((a,b)=>a.request_number-b.request_number);
 const history=previous.filter(x=>x.response&&(session.ai_access==='both'||x.phase===body.phase)).flatMap(x=>[{role:'user',content:x.prompt},{role:'assistant',content:x.response}]);
 const messages=[{role:'system',content:writingPrompt(session)},...history,{role:'user',content:body.message}];
 const estimate=Math.ceil(JSON.stringify(messages).length/3); // conservative pre-check; replaced by actual usage
 if(estimate>inputLeft) return ok({error:'This message and the conversation so far are longer than your remaining AI allowance. Try a shorter message. You can keep writing and submit your story.'});
 const n=previous.reduce((m,x)=>Math.max(m,x.request_number),0)+1;
 const reserved=await database(env,'ai_requests',{method:'POST',body:JSON.stringify({session_id:session.id,request_number:n,phase:body.phase,prompt:body.message,input_tokens:estimate,output_tokens:outputLeft})});
 if(reserved.status===409) return ok({error:BUSY});
 if(!reserved.ok) throw new Error('Could not reserve AI request');
 // Keep sessions.writing_model equal to the model actually serving this participant.
 if(session.writing_model!==WRITING_MODEL){await rows(env,`sessions?id=eq.${session.id}`,{method:'PATCH',body:JSON.stringify({writing_model:WRITING_MODEL})});session.writing_model=WRITING_MODEL;}
 const settle=fields=>rows(env,`ai_requests?session_id=eq.${session.id}&request_number=eq.${n}`,{method:'PATCH',body:JSON.stringify({...fields,settled_at:new Date().toISOString()})});
 const stream=typeof onDelta==='function';
 let response;
 try {
  response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',signal:AbortSignal.timeout(280000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${env.OPENAI_API_KEY}`},body:JSON.stringify({
   model:WRITING_MODEL,store:false,reasoning_effort:'low',max_completion_tokens:Math.min(outputLeft,MODEL_MAX_OUTPUT),messages,...(stream?{stream:true,stream_options:{include_usage:true}}:{})
  })});
 } catch(error) { await settle({}); throw error; } // unknown charge: keep the full reservation
 if(!response.ok) {
  await settle({input_tokens:0,output_tokens:0});
  console.error('Writing provider returned',response.status,(await response.text().catch(()=>'')).slice(0,500));
  return {status:503,data:{error:'The AI writing assistant could not respond. Please try again in a moment.'}};
 }
 let data;
 try { data=stream?await readChatStream(response,onDelta):await response.json(); }
 catch(error) { await settle({}); throw error; }
 const content=data.choices?.[0]?.message?.content||'';
 const usage=data.usage, metered=Number.isSafeInteger(usage?.prompt_tokens)&&Number.isSafeInteger(usage?.completion_tokens);
 await settle({...(metered?{input_tokens:usage.prompt_tokens,output_tokens:usage.completion_tokens}:{}),...(content?{response:content,response_at:new Date().toISOString()}:{})});
 const inputRemaining=inputLeft-(metered?usage.prompt_tokens:estimate), outputRemaining=outputLeft-(metered?usage.completion_tokens:outputLeft);
 const blocked=inputRemaining<=0||outputRemaining<=0;
 if(!content) return ok({blocked,error:blocked?EXHAUSTED:'The assistant did not return any text. Please try again.'});
 return ok({content,model:data.model,requestNumber:n,blocked,inputRemaining,outputRemaining,...(blocked?{error:EXHAUSTED}:{})});
}
const denied = (error='This study link is not currently available.') => ({status:403,data:{error}});
async function rows(env,path,options) {
 const r = await database(env,path,options);
 if (!r.ok) throw new Error('Database operation failed');
 return r.json();
}
export function phaseAllowed(session, phase, now=Date.now()) {
 const start = session[`${phase}_started_at`];
 return ['rough','final'].includes(phase) && !session.finished_at && !session.revoked && start &&
  (phase !== 'rough' || !session.final_started_at) &&
  (session.ai_access === 'both' || session.ai_access === phase) && (session.data_kind === 'preview' || now < Date.parse(start)+720000);
}
// Prolific external-link entry: Prolific appends PROLIFIC_PID and SESSION_ID to the study URL.
// Both PROLIFIC_PID and SESSION_ID must be well-formed Prolific IDs (24 hex characters). No Prolific API call; STUDY_ID is ignored.
// Each PROLIFIC_PID can enroll once (participants.prolific_id is unique).
export function verifyProlific(body) {
 return /^[a-f0-9]{24}$/i.test(body.prolificId || '') && /^[a-f0-9]{24}$/i.test(body.prolificSessionId || '');
}
const prolificSession = body => /^[a-f0-9]{24}$/i.test(body.prolificSessionId || '') ? body.prolificSessionId : null;
const PILOT_SESSION_TTL_MS = 365*24*3600*1000;
// EARLY=rough, LATE=final, CONTINUOUS=both, CONTINUOUS-RANDOM=random-noun (target 50 each, n=200).
export const MAIN_CONDITIONS = ['rough','final','both','random-noun'];
// Each new participant joins a condition with the fewest sessions that are finished or still in progress
// (not banned, not expired), so returned/abandoned Prolific places free up. Ties are broken at random.
export async function balancedCondition(env,dataKind) {
 const now=encodeURIComponent(new Date().toISOString());
 const taken=await rows(env,`sessions?data_kind=eq.${dataKind}&condition=in.(${MAIN_CONDITIONS.join(',')})&or=(finished_at.not.is.null,and(revoked.is.false,expires_at.gt.${now}))&select=condition`);
 const counts=MAIN_CONDITIONS.map(c=>taken.filter(x=>x.condition===c).length), low=Math.min(...counts);
 const options=MAIN_CONDITIONS.filter((c,i)=>counts[i]===low);
 return options[randomInt(options.length)];
}
export async function studyRequest(body, {env=process.env,cookie='',secure=true,onDelta=null}={}) {
 try {
  if (!body || typeof body.action !== 'string') return {status:400,data:{error:'Invalid request'}};
  if (body.action === 'start') {
   if (env.STUDY_ENROLLMENT_OPEN !== 'true') return denied();
   const manualAllowed = ['walkthrough', 'test', 'preview'].includes(env.STUDY_MODE) || env.STUDY_ALLOW_CONDITION_OVERRIDE === 'true';
   let invitation = null;
   if (body.pilot) {
    if (env.STUDY_MODE !== 'test' || env.STUDY_DATA_KIND !== 'pilot' || typeof body.pilot !== 'string') return denied('Invalid pilot invitation.');
    const invitations = JSON.parse(env.PILOT_INVITATIONS || '{}');
    invitation = Object.hasOwn(invitations, body.pilot) ? invitations[body.pilot] : null;
    if (!invitation || !/^LAB-[A-Z0-9-]+$/.test(invitation.id) || !['rough','final','random-noun'].includes(invitation.condition)) return denied('Invalid pilot invitation.');
    if (body.condition && body.condition !== invitation.condition) return denied('This pilot invitation has a fixed condition.');
    if (body.noun) return denied('Nouns are assigned automatically for this pilot invitation.');
   }
   const condition = invitation?.condition || body.condition;
   if (condition != null && condition !== '') {
    if (!manualAllowed) return denied('Manual condition links are not enabled for this study.');
    if (!['rough', 'final', 'both', 'random-noun'].includes(condition)) return {status:400,data:{error:'Condition must be rough, final, both, or random-noun.'}};
   }
   const nounOverride = body.noun || null;
   if (nounOverride && (!['test','walkthrough','preview'].includes(env.STUDY_MODE) || condition !== 'random-noun' || !NOUNS.includes(nounOverride))) return denied('Noun overrides are available only for random-noun pilot tests and must use a listed noun.');
   if (env.STUDY_MODE === 'walkthrough') {
    const previous = readSession(cookie, env);
    const id = previous?.mode === 'walkthrough' ? previous.id : randomUUID();
    const signed = issueSession(id,env,Date.now(),'walkthrough');
    return {...ok({walkthrough:true,testSession:true,prolificId:'PREVIEW',group:'AI-DIV',aiAccess:condition === 'random-noun' ? 'both' : condition || 'both'}),cookie:`${COOKIE}=${signed}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200${secure?'; Secure':''}`};
   }
   // Researcher test links for the live Prolific study: a PROLIFIC_PID starting with eight f's (never a real Prolific ID)
   // is stored as data_kind 'test', never counts toward the condition quotas, and gets no completion code.
   const researcherTest = env.STUDY_MODE === 'prolific' && /^f{8}/i.test(body.prolificId || '');
   const dataKind = env.STUDY_MODE === 'preview' ? 'preview' : env.STUDY_MODE === 'prolific' ? (researcherTest ? 'test' : 'main') : env.STUDY_DATA_KIND === 'pilot' ? 'pilot' : 'test';
   // Personal pilot invitations never time out: each reopen extends the session. Bans (revoked) still end it.
   const ttl = invitation ? PILOT_SESSION_TTL_MS : 7200000;
   const sessionCookie = sid => `${COOKIE}=${issueSession(sid,env,Date.now(),'study',ttl)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl/1000}${secure?'; Secure':''}`;
   let existing = await requireSession(cookie,{},env);
   if (invitation && existing && existing.prolific_id !== invitation.id) return denied('A different participant is already using this browser. Please open your invitation in a separate browser profile.');
   if (invitation && !existing) {
    const previous = await rows(env, `sessions?prolific_id=eq.${encodeURIComponent(invitation.id)}&select=*`);
    existing = previous[0] || null;
    if (existing?.revoked) return denied('This pilot session has ended. Please contact the researcher if you need another test.');
   }
   // Prolific participants who lost their cookie (new tab, other browser, cleared data) resume their own session by PROLIFIC_PID.
   // A browser cookie from a different Prolific participant must never be reused for this one.
   if (env.STUDY_MODE === 'prolific' && existing && verifyProlific(body) && existing.prolific_id !== body.prolificId) existing = null;
   const prolificResume = env.STUDY_MODE === 'prolific' && !existing && verifyProlific(body);
   if (prolificResume) {
    existing = (await rows(env, `sessions?prolific_id=eq.${encodeURIComponent(body.prolificId)}&data_kind=eq.${dataKind}&select=*&order=started_at.desc`))[0] || null;
    if (existing?.revoked) return denied('This study session has ended. Please contact the researcher through Prolific.');
   }
   if ((invitation || prolificResume) && existing && !existing.finished_at) {
    const expires_at = new Date(Date.now()+ttl).toISOString();
    await rows(env,`sessions?id=eq.${existing.id}`,{method:'PATCH',body:JSON.stringify({expires_at})});
    existing.expires_at = expires_at;
   }
   if (existing && !(env.STUDY_MODE === 'preview' && (body.restartPreview === true || (condition && (existing.condition || existing.ai_access) !== condition) || (nounOverride && existing.assigned_noun !== nounOverride)))) {
    if ((existing.data_kind || 'test') !== dataKind) return denied('Please open this study in a separate browser profile.');
    if (condition && (existing.condition || existing.ai_access) !== condition) return denied('This session already has a different condition. Use a separate browser profile for a new test session; an existing participant cannot switch conditions.');
    if (nounOverride && existing.assigned_noun !== nounOverride) return denied('This session already has a noun. Use a separate browser profile for a new pilot test.');
    return {...ok({sessionId:existing.id,prolificId:existing.prolific_id,group:existing.group_key,aiAccess:existing.ai_access,testSession:existing.test_session,dataKind:existing.data_kind,completed:!!existing.finished_at,completionCode:existing.finished_at && (!existing.test_session || env.STUDY_MODE === 'prolific') ? env.PROLIFIC_COMPLETION_CODE : null}), ...(invitation || prolificResume ? {cookie:sessionCookie(existing.id)} : {})};
   }
   const test = ['test','preview'].includes(env.STUDY_MODE);
   if (!test && !/^[A-Z0-9]{6,16}$/.test(env.PROLIFIC_COMPLETION_CODE || '')) return denied('Study completion is not configured.');
   if (test ? env.STUDY_MODE !== 'preview' && env.STUDY_TEST_OPEN_ENTRY !== 'true' && !invitation && !equalSecret(body.invite,env.STUDY_INVITE_CODE) : env.STUDY_MODE !== 'prolific' || !verifyProlific(body)) return denied('Please use your authorized study invitation.');
   const id = randomUUID(), prolificId = test ? invitation?.id || `TEST-${randomUUID()}` : body.prolificId;
   // Main study: balanced random assignment across the four conditions (also opt-in for QA with STUDY_ASSIGNMENT=balanced).
   const balanced = env.STUDY_MODE === 'prolific' || env.STUDY_ASSIGNMENT === 'balanced';
   const selectedCondition = (manualAllowed && condition) || (balanced ? await balancedCondition(env,dataKind) : env.STUDY_CONDITION || env.STUDY_AI_ACCESS || 'both');
   const access = selectedCondition === 'random-noun' ? 'both' : selectedCondition;
   if (!['rough','final','both','neither'].includes(access)) throw new Error('Invalid AI schedule');
   const group = 'AI-DIV';
   if (selectedCondition === 'random-noun') {
    const enrolled = await rows(env,'rpc/enroll_random_noun_v2',{method:'POST',body:JSON.stringify({
     p_id:id,p_participant:prolificId,p_test:test||researcherTest,p_submission:test?null:prolificSession(body),
     p_kind:dataKind,p_pool:test||researcherTest?dataKind:'main',p_override:nounOverride,p_nouns:NOUNS,
     p_prompt:NOUN_PROMPT,p_version:NOUN_PROMPT_VERSION,p_model:WRITING_MODEL
    })});
    if (!enrolled[0]?.assigned_noun) throw new Error('Could not assign noun');
    if (invitation) await rows(env,`sessions?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({expires_at:new Date(Date.now()+ttl).toISOString()})});
   } else {
   const participant = await database(env,'participants',{method:'POST',body:JSON.stringify({prolific_id:prolificId,group_key:group})});
   if (participant.status === 409) return denied('This participant has already started the study. Please contact the researcher.');
   if (!participant.ok) throw new Error('Could not enroll');
   await rows(env,'sessions',{method:'POST',body:JSON.stringify({id,prolific_id:prolificId,group_key:group,ai_access:access,condition:selectedCondition,test_session:test||researcherTest,data_kind:dataKind,prolific_submission_id:test?null:prolificSession(body),writing_model:WRITING_MODEL,expires_at:new Date(Date.now()+ttl).toISOString()})});
   }
   return {...ok({sessionId:id,prolificId,group,aiAccess:access,testSession:test||researcherTest,dataKind}),cookie:sessionCookie(id)};
  }
  if (env.STUDY_MODE === 'walkthrough') return denied('Preview does not save study data.');
  const session = await requireSession(cookie,body,env);
  if (!session) return denied('A valid study session is required.');
  if(body.action==='credit_variant') {
   // Simple randomization: a fair coin per participant, independent of condition.
   // The result is stored once and never changes for the session.
   if(session.credit_variant) return ok({variant:session.credit_variant});
   const variant=randomInt(2)?'idea_primed':'unprimed';
   const set=await rows(env,`sessions?id=eq.${session.id}&credit_variant=is.null`,{method:'PATCH',body:JSON.stringify({credit_variant:variant})});
   if(set.length) return ok({variant});
   const stored=(await rows(env,`sessions?id=eq.${session.id}&select=credit_variant`))[0];
   return ok({variant:stored?.credit_variant||variant});
  }
  if(body.action === 'events') {
   const uuid=/^[a-f0-9-]{36}$/i;
   if(!Array.isArray(body.items)||body.items.length>50||body.items.some(x=>
    !uuid.test(x.event_id)||!uuid.test(x.stream_id)||!Number.isSafeInteger(x.sequence)||x.sequence<1||
    !Number.isFinite(x.elapsed_ms)||x.elapsed_ms<0||!Number.isFinite(Date.parse(x.client_at))||
    !['brainstorm','rough','final'].includes(x.phase)||!['keydown','keyup','edit','focus','blur','selection','shortcut','chat_submit','chat_response_displayed','chat_response_copied','chat_attachment','chat_error','phase_open','checkpoint','visibility'].includes(x.type)||
    !(x.phase==='brainstorm'?['quick_ideas','main_char','setting','conflict','resolution','plot','page']:['draft','chat','page']).includes(x.target)||!x.payload||typeof x.payload!=='object'||Array.isArray(x.payload)||JSON.stringify(x.payload).length>150000
   ))return {status:400,data:{error:'Invalid interaction events'}};
   if(body.items.length)await rows(env,'interaction_events?on_conflict=event_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(body.items.map(x=>({event_id:x.event_id,session_id:session.id,stream_id:x.stream_id,sequence:x.sequence,client_at:x.client_at,elapsed_ms:x.elapsed_ms,phase:x.phase,type:x.type,target:x.target,payload:x.payload,version:1})))});
   return ok({saved:true});
  }
  if (session.finished_at) return body.action === 'finish' ? ok({saved:true,completionCode:session.test_session?null:env.PROLIFIC_COMPLETION_CODE}) : denied('This session is complete.');
  if (body.action === 'ban') {
   await rows(env,`sessions?id=eq.${session.id}`,{method:'PATCH',body:JSON.stringify({revoked:true})});
   return ok({saved:true});
  }
  if (body.action === 'phase') {
   if (!['brainstorm','rough','final'].includes(body.phase)) return denied();
   if (body.phase === 'final') {
    const rough = await rows(env,`study_records?session_id=eq.${session.id}&kind=eq.rough_draft&select=session_id`);
    if (!rough.length) return denied('Please finish your rough draft first.');
   }
   const field = `${body.phase}_started_at`;
   const result = await rows(env,`sessions?id=eq.${session.id}&${field}=is.null`,{method:'PATCH',body:JSON.stringify({[field]:new Date().toISOString()})});
   return ok({startedAt:result[0]?.[field] || session[field]});
  }
  if (body.action === 'snapshots') {
   if (!Array.isArray(body.items) || body.items.length > 100 || body.items.some(x=>!['brainstorm','writing'].includes(x.phase)||!['main','chat'].includes(x.textbox)||typeof x.text!=='string'||x.text.length>50000)) return {status:400,data:{error:'Invalid snapshots'}};
   if (body.items.length) await rows(env,'snapshots',{method:'POST',body:JSON.stringify(body.items.map(x=>({session_id:session.id,phase:x.phase,textbox:x.textbox,text:x.text,client_at:Number.isFinite(Date.parse(x.timestamp))?x.timestamp:null,writing_phase:['rough','final'].includes(x.writingPhase)?x.writingPhase:null,timestamp:new Date().toISOString()})))});
   return ok({saved:true});
  }
  if (body.action === 'chat') {
   if (!phaseAllowed(session,body.phase)) return denied('AI is not available in this section.');
   if (!env.OPENAI_API_KEY) return {status:503,data:{error:'The writing assistant is not configured yet.'}};
   if (typeof body.message !== 'string' || !body.message.trim() || body.message.length>20000) return {status:400,data:{error:'Please enter a prompt under 20,000 characters.'}};
   return await chatWithAllowance(body,session,env,onDelta);
  }
  if(body.action==='finish') {
   const quiz=(await rows(env,`recall_generations?session_id=eq.${session.id}&select=story,responses`))[0];
   const survey=(await rows(env,`study_records?session_id=eq.${session.id}&kind=eq.survey&select=payload`))[0];
   const rough=(await rows(env,`study_records?session_id=eq.${session.id}&kind=eq.rough_draft&select=payload,created_at`))[0];
   if((!quiz?.responses && !(session.data_kind === 'preview' && quiz?.story))||!survey||!rough) return denied('Please submit the survey and quiz first.');
   const chat=await rows(env,`ai_requests?session_id=eq.${session.id}&order=request_number.asc&select=prompt,response`);
   const payload={session_id:session.id,brainstorm_text:rough.payload.brainstorm||'',final_text:quiz.story,word_count:quiz.story.trim().split(/\s+/).length,attention_meta:body.attentionMeta||{},survey_responses:{...survey.payload,quiz:quiz.responses || {status:'skipped_preview'}},ai_transcript:chat.flatMap(x=>[{role:'user',content:x.prompt},...(x.response?[{role:'assistant',content:x.response}]:[])])};
   await rows(env,'submissions?on_conflict=session_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(payload)});
   await rows(env,`sessions?id=eq.${session.id}&finished_at=is.null`,{method:'PATCH',body:JSON.stringify({finished_at:new Date().toISOString(),section_seconds:sectionSeconds(session,rough)})});
   return ok({saved:true,completionCode:session.test_session && env.STUDY_MODE !== 'prolific' ? null : env.PROLIFIC_COMPLETION_CODE});
  }
  return {status:400,data:{error:'Unknown action'}};
 } catch(error) {console.error('Study request failed:',error.message);return {status:503,data:{error:'The study could not save or load your data. Please retry or contact the researcher.'}};}
}
