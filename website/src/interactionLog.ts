// Optional telemetry uses its own bounded transport and never reports draft-save failures.
const streamId=crypto.randomUUID();
let sequence=0;
type EventRow={event_id:string;stream_id:string;sequence:number;client_at:string;elapsed_ms:number;phase:string;type:string;target:string;payload:Record<string,unknown>;version:number};
type State={queue:EventRow[];queuedBytes:number;pending?:Promise<void>;retryAt:number;failures:number;stopped:boolean;dropped:number};
const sizes=new WeakMap<EventRow,number>();
const states=new Map<string,State>();
const encoder=new TextEncoder();
const bytes=(x:unknown)=>encoder.encode(JSON.stringify(x)).length;
function state(id:string) {
 if(!states.has(id))states.set(id,{queue:[],queuedBytes:0,retryAt:0,failures:0,stopped:false,dropped:0});
 return states.get(id)!;
}
export function logInteraction(id:string|null|undefined,phase:string,type:string,target:string,payload:Record<string,unknown>={}) {
 if(!id||['keydown','keyup','selection','checkpoint'].includes(type))return;
 const s=state(id);if(s.stopped)return;
 let data={...payload};
 if(bytes(data)>32000) {
  data={...data,insertedLength:typeof data.inserted==='string'?data.inserted.length:data.insertedLength,deletedLength:typeof data.deleted==='string'?data.deleted.length:data.deletedLength,textOmitted:true};
  delete data.inserted;delete data.deleted;
  if(bytes(data)>32000){s.dropped++;return;}
 }
 const event={event_id:crypto.randomUUID(),stream_id:streamId,sequence:++sequence,client_at:new Date().toISOString(),elapsed_ms:performance.now(),phase,type,target,payload:data,version:2};
 const size=bytes(event);sizes.set(event,size);s.queue.push(event);s.queuedBytes+=size;
 while(s.queue.length>2000||s.queuedBytes>1048576){const removed=s.queue.shift()!;s.queuedBytes-=sizes.get(removed)!;s.dropped++;}
}
export async function flushInteractions(id:string|null|undefined):Promise<void> {
 if(!id)return;const s=state(id);
 if(s.pending)return s.pending;
 if(s.stopped||Date.now()<s.retryAt||!s.queue.length)return;
 const batch:EventRow[]=[];
 for(const event of s.queue.slice(0,100)) {if(bytes([...batch,event])>200000)break;batch.push(event);}
 const dropped=s.dropped;
 s.pending=(async()=>{
  try {
   const response=await fetch('/api/study',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'events',sessionId:id,items:batch,droppedEvents:dropped}),signal:AbortSignal.timeout(12000)});
   if(!response.ok) {
    if([400,401,403,404,413].includes(response.status)){s.stopped=true;return;}
    const retry=Number(response.headers.get('Retry-After'));
    if(Number.isFinite(retry)&&retry>0)s.retryAt=Date.now()+retry*1000;
    throw new Error('Optional logging unavailable');
   }
   const result=await response.json();
   if(result.disabled){s.stopped=true;s.queue=[];s.queuedBytes=0;return;}
   if(result.saved!==true)throw new Error('Missing logging acknowledgment');
   const sent=new Set(batch.map(x=>x.event_id));s.queue=s.queue.filter(x=>{if(!sent.has(x.event_id))return true;s.queuedBytes-=sizes.get(x)!;return false;});s.dropped=Math.max(0,s.dropped-dropped);
   s.failures=0;s.retryAt=Date.now()+2000;
  } catch {
   s.failures++;s.retryAt=Math.max(s.retryAt,Date.now()+Math.min(60000,3000*2**Math.min(s.failures-1,5))*(0.75+Math.random()*0.25));
  } finally {s.pending=undefined;}
 })();
 return s.pending;
}
export function flushInteractionsInBackground(id:string|null|undefined) {void flushInteractions(id);}
export function startInteractionUploads(id:string) {
 let stopped=false;let timer:ReturnType<typeof setTimeout>;
 const tick=()=>{if(stopped)return;flushInteractionsInBackground(id);timer=setTimeout(tick,13500+Math.random()*3000);};
 timer=setTimeout(tick,13500+Math.random()*3000);
 const online=()=>flushInteractionsInBackground(id);window.addEventListener('online',online);
 return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener('online',online);};
}
export function textEdit(before:string,after:string) {
 let start=0;while(start<before.length&&start<after.length&&before[start]===after[start])start++;
 let endBefore=before.length,endAfter=after.length;
 while(endBefore>start&&endAfter>start&&before[endBefore-1]===after[endAfter-1]){endBefore--;endAfter--;}
 return {start,deleted:before.slice(start,endBefore),inserted:after.slice(start,endAfter),deletedLength:endBefore-start,insertedLength:endAfter-start,length:after.length};
}
