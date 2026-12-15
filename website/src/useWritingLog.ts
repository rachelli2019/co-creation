import {useEffect,useRef} from 'react';
import {logInteraction,flushInteractionsInBackground,textEdit} from './interactionLog';
export function useWritingLog(sessionId:string|null|undefined,phase:string,enabled:boolean,text:string,chat:string) {
 useTextFieldLog(sessionId,phase,enabled,{draft:text,chat});
}

// Only explicitly marked textareas whose field belongs to this mounted phase are logged.
export function useTextFieldLog(sessionId:string|null|undefined,phase:string,enabled:boolean,fields:Record<string,string>) {
 const previous=useRef({...fields});
 const input=useRef<Record<string,Record<string,unknown>>>({});
 useEffect(()=>{
  if(!enabled||!sessionId)return;
  const record=(type:string,target:string,payload:Record<string,unknown>={})=>logInteraction(sessionId,phase,type,target,payload);
  record('phase_open','page');

  const listener=(event:Event)=>{
   const el=event.target;
   if(!(el instanceof HTMLTextAreaElement))return;
   const target=el.id==='ai-prompt'?'chat':el.dataset.trace;
   if(!target||!Object.hasOwn(previous.current,target))return;
   const selection={start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection};
   if(event.type==='beforeinput') {
    const e=event as InputEvent;input.current[target]={inputType:e.inputType,isComposing:e.isComposing,selectionBefore:selection};return;
   }
   if(event.type==='input') {
    record('edit',target,{...textEdit(previous.current[target],el.value),...(input.current[target]||{inputType:'unknown'}),offsetUnit:'UTF-16'});
    previous.current[target]=el.value;delete input.current[target];
   } else record(event.type,target,{selection});
  };
  const click=(e:Event)=>{
   const button=e.target instanceof Element?e.target.closest('button'):null;
   const label=button?.textContent?.trim();
   if(label&&['Add to draft','Add draft to prompt','Add outline to prompt','Add outline to chatbox'].includes(label))record('shortcut','page',{action:label,requestNumber:button?.dataset.requestNumber ? Number(button.dataset.requestNumber) : null});
  };
  const visibility=()=>{record('visibility','page',{state:document.visibilityState});flushInteractionsInBackground(sessionId);};
  const events=['beforeinput','input','focus','blur'];
  events.forEach(type=>document.addEventListener(type,listener,true));
  document.addEventListener('click',click,true);document.addEventListener('visibilitychange',visibility);

  return ()=>{events.forEach(type=>document.removeEventListener(type,listener,true));document.removeEventListener('click',click,true);document.removeEventListener('visibilitychange',visibility);record('phase_close','page');flushInteractionsInBackground(sessionId);};
 },[sessionId,phase,enabled]);
 useEffect(()=>{
  for(const [target,next] of Object.entries(fields)) {
   if(enabled&&previous.current[target]!==next)logInteraction(sessionId,phase,'edit',target,{...textEdit(previous.current[target],next),...(input.current[target]||{inputType:'application'}),offsetUnit:'UTF-16'});
   previous.current[target]=next;delete input.current[target];
  }
 },[fields,sessionId,phase,enabled]);
}
