import {requireSession} from './study-auth.mjs';
const types=new Set(['edit','focus','blur','shortcut','chat_submit','chat_response_first_visible','chat_response_displayed','chat_response_copied','chat_attachment','chat_error','phase_open','phase_close','visibility']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function loggingRequest(body,{env,cookie}) {
 if(env.INTERACTION_LOGGING_ENABLED==='false')return {status:200,data:{disabled:true}};
 if(!env.LOGGING_SUPABASE_URL||!env.LOGGING_SUPABASE_SECRET_KEY||env.LOGGING_SUPABASE_URL.replace(/\/$/,'')===env.SUPABASE_URL?.replace(/\/$/,''))return {status:503,data:{error:'Logging is not configured'}};
 const items=body.items;
 if(!Array.isArray(items)||items.length>100||Buffer.byteLength(JSON.stringify(body))>220000||
  !Number.isSafeInteger(body.droppedEvents??0)||(body.droppedEvents??0)<0||items.some(x=>!x||
   !uuid.test(x.event_id)||!uuid.test(x.stream_id)||!Number.isSafeInteger(x.sequence)||x.sequence<1||x.version!==2||
   !Number.isFinite(x.elapsed_ms)||x.elapsed_ms<0||!Number.isFinite(Date.parse(x.client_at))||!types.has(x.type)||
   !['brainstorm','rough','final'].includes(x.phase)||
   !(x.phase==='brainstorm'?['quick_ideas','main_char','setting','conflict','resolution','plot','page']:['draft','chat','page']).includes(x.target)||
   !x.payload||typeof x.payload!=='object'||Array.isArray(x.payload)||Buffer.byteLength(JSON.stringify(x.payload))>32000))return {status:400,data:{error:'Invalid interaction events'}};
 const session=await requireSession(cookie,body,env);
 if(!session)return {status:403,data:{error:'A valid study session is required'}};
 if(items.some(x=>x.type==='edit'&&(!Number.isSafeInteger(x.payload.start)||x.payload.start<0||(!x.payload.textOmitted&&(typeof x.payload.inserted!=='string'||typeof x.payload.deleted!=='string')))))return {status:400,data:{error:'Invalid edit payload'}};
 if(!items.length)return {status:200,data:{saved:true}};
 const key=env.LOGGING_SUPABASE_SECRET_KEY;
 const response=await fetch(`${env.LOGGING_SUPABASE_URL}/rest/v1/interaction_events?on_conflict=event_id`,{
  method:'POST',signal:AbortSignal.timeout(8000),headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:`Bearer ${key}`}), 'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=minimal'},
  body:JSON.stringify(items.map((x,i)=>({event_id:x.event_id,session_id:session.id,stream_id:x.stream_id,sequence:x.sequence,client_at:x.client_at,elapsed_ms:x.elapsed_ms,phase:x.phase,type:x.type,target:x.target,payload:{...x.payload,...(i===0&&body.droppedEvents?{droppedEventsBeforeBatch:body.droppedEvents}:{})},version:2})))
 });
 return response.ok?{status:200,data:{saved:true}}:{status:503,data:{error:'Optional logging unavailable'}};
}
