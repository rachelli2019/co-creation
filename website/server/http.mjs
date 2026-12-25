import {sameOrigin,requireSession,readSession} from './study-auth.mjs';
import {studyRequest} from './study.mjs';
import {recallRequest,mockQuestions,scoreQuestions} from './recall.mjs';
import {mockExtraction,sampledQuestions,createAttribution} from './commitments.mjs';
export async function dispatch(path,body,req,env,allowPreview=false,onDelta=null) {
 if (!sameOrigin(req)) return {status:403,data:{error:'Cross-site requests are not allowed'}};
 if(path==='/api/study') return studyRequest(body,{env,cookie:req.headers.cookie,secure:!allowPreview,onDelta});
 if (env.STUDY_MODE === 'walkthrough') {
  const token=readSession(req.headers.cookie,env);
  if (token?.mode !== 'walkthrough' || !body?.preview) return {status:403,data:{error:'A preview invitation is required'}};
  const id=`preview-${token.id}`;
  const questions=mockQuestions();
  if(body.action==='generate') return {status:200,data:{id,simulated:true,questions:questions.map((q,i)=>({id:`recall_${i+1}`,category:q.category,question:q.question,choices:[...q.choices,'None of the above']}))}};
  if(body.action==='save_record') return {status:200,data:{saved:true,simulated:true}};
  if(body.action==='prepare_commitments') return {status:200,data:{status:'ready'}};
  if(body.action==='commitment_questions' && body.id===id) return {status:200,data:{status:'ready',questions:sampledQuestions(mockExtraction()),simulated:true}};
  if(body.action==='submit_commitments' && body.id===id) {
   try {return {status:200,data:{attribution:createAttribution({commitment_extraction:mockExtraction()},body)}};}
   catch(error){return {status:400,data:{error:error.message}};}
  }
  if(body.action==='score' && body.id===id) {
   try {const scored=scoreQuestions(questions,body.answers);return {status:200,data:{...scored,generationId:id,bonusCents:scored.score*10,simulated:true,submittedAt:new Date().toISOString()}};}
   catch {return {status:400,data:{error:'Answer all five questions'}};}
  }
  return {status:400,data:{error:'Invalid preview request'}};
 }
 if(allowPreview && body?.preview===true) return recallRequest(body,{env,allowPreview:true});
 const session=await requireSession(req.headers.cookie,body||{},env);
 if(!session || session.finished_at || body?.preview) return {status:403,data:{error:'A valid study session is required'}};
 if(body.action==='save_record' && body.kind==='rough_draft') {
  if(typeof body.payload?.text !== 'string' || !body.payload.text.trim()) return {status:400,data:{error:'Please add your rough draft before continuing.'}};
  if(!session.rough_started_at || (session.data_kind !== 'preview' && Date.now()<Date.parse(session.rough_started_at)+300000)) return {status:403,data:{error:'Please spend at least 5 minutes on your rough draft.'}};
  body.payload={...body.payload,aiAccess:session.ai_access,phaseSeconds:720,extraTimeMs:Math.max(0,Date.now()-Date.parse(session.rough_started_at)-720000),completedAt:new Date().toISOString()};
 }
 // Stamp the server-assigned credit wording onto the saved survey.
 if(body.action==='save_record' && body.kind==='survey' && body.payload && typeof body.payload==='object') body.payload={...body.payload,creditVariant:session.credit_variant||null};
 if(body.action==='generate' && (!session.final_started_at || (session.data_kind !== 'preview' && Date.now()<Date.parse(session.final_started_at)+300000))) return {status:403,data:{error:'Please complete the final draft section first.'}};
 return recallRequest({...body,sessionId:session.id},{env});
}
export async function handle(req,res,{env=process.env,allowPreview=false,path=req.url?.split('?')[0]}={}) {
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 if(req.method!=='POST'){res.statusCode=405;res.end(JSON.stringify({error:'POST required'}));return;}
 if(!String(req.headers['content-type']||'').startsWith('application/json')){res.statusCode=415;res.end(JSON.stringify({error:'JSON required'}));return;}
 try {
  let body=req.body;
  if(body===undefined){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>500000){res.statusCode=413;res.end(JSON.stringify({error:'Request too large'}));return;}}body=JSON.parse(raw);}
  else if(typeof body==='string') body=JSON.parse(body);
  if(JSON.stringify(body||{}).length>500000){res.statusCode=413;res.end(JSON.stringify({error:'Request too large'}));return;}
  if(path==='/api/study' && body?.action==='chat' && body.stream===true) {
   // Newline-delimited JSON: {type:'delta',text} lines, then one {type:'done',status,data} line.
   res.statusCode=200;res.setHeader('Content-Type','application/x-ndjson');res.setHeader('X-Accel-Buffering','no');
   res.flushHeaders?.();
   const line=value=>res.write(JSON.stringify(value)+'\n');
   let result;
   try {result=await dispatch(path,body,req,env,allowPreview,text=>line({type:'delta',text}));}
   catch {result={status:503,data:{error:'The study service is unavailable. Please try again.'}};}
   line({type:'done',status:result.status,data:result.data});res.end();return;
  }
  const result=await dispatch(path,body,req,env,allowPreview);
  if(result.cookie)res.setHeader('Set-Cookie',result.cookie);
  res.statusCode=result.status;res.end(JSON.stringify(result.data));
 } catch {res.statusCode=503;res.end(JSON.stringify({error:'The study service is unavailable. Please try again.'}));}
}
