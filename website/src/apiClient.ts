const failures = new Map<string, string>();
const listeners = new Set<() => void>();
export function connectionErrors() { return [...failures.values()]; }
export function subscribeConnectionErrors(listener: () => void) {
 listeners.add(listener);
 return () => {listeners.delete(listener);};
}
function report(key: string, message?: string) {
 if (message) failures.set(key,message); else failures.delete(key);
 listeners.forEach(listener => listener());
}
const labels: Record<string,string> = {
 start:'Starting the study', phase:'Starting the writing section', chat:'Contacting the AI writing assistant',
 events:'Saving your interaction log', snapshots:'Saving your progress', save_record:'Saving your responses', generate:'Preparing your quiz',
 status:'Checking your quiz', score:'Submitting your quiz', finish:'Submitting your study',
};
export async function apiRequest(path: string, body: Record<string,unknown>, signal?: AbortSignal) {
 const action=String(body.action || 'request');
 const key=`${path}:${action}:${body.kind || ''}`;
 const label=labels[action] || 'Connecting to the study';
 try {
  let response: Response;
  try {
   response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:signal || AbortSignal.timeout(60000)});
  } catch (error) {
   const timedOut=error instanceof Error && ['TimeoutError','AbortError'].includes(error.name);
   throw new Error(timedOut ? 'The request timed out. Please retry. It may already have reached the server.' : 'Cannot connect to the study server. Check your internet connection and retry.');
  }
  let result;
  try {result=await response.json();}
  catch {throw new Error(`The study server returned an unexpected response (${response.status}). Please retry.`);}
  if(!response.ok) throw new Error(typeof result?.error === 'string' ? result.error : `The study service is unavailable (${response.status}). Please retry.`);
  report(key);
  return result;
 } catch(error) {
  // Commitment preparation is a background operation. Its own post-quiz panel
  // handles retries/unavailability; do not alarm participants during recall.
  if (action !== 'prepare_commitments') report(key,`${label}: ${error instanceof Error ? error.message : 'Please retry.'}`);
  throw error;
 }
}
// Streams a chat reply as newline-delimited JSON; onDelta receives text as it arrives.
export async function apiStream(path: string, body: Record<string,unknown>, onDelta: (text: string) => void, signal?: AbortSignal) {
 const action=String(body.action || 'request');
 const key=`${path}:${action}:`;
 const label=labels[action] || 'Connecting to the study';
 try {
  let response: Response;
  try {
   response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,stream:true}),signal:signal || AbortSignal.timeout(300000)});
  } catch (error) {
   const timedOut=error instanceof Error && ['TimeoutError','AbortError'].includes(error.name);
   throw new Error(timedOut ? 'The request timed out. Please retry. It may already have reached the server.' : 'Cannot connect to the study server. Check your internet connection and retry.');
  }
  if(!response.ok || !response.body) {
   let result; try {result=await response.json();} catch {/* not JSON */}
   throw new Error(typeof result?.error === 'string' ? result.error : `The study service is unavailable (${response.status}). Please retry.`);
  }
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let buffer='', done: {status:number; data:any} | null=null;
  const handle=(line: string) => {
   if(!line.trim()) return;
   const event=JSON.parse(line);
   if(event.type==='delta' && typeof event.text==='string') onDelta(event.text);
   else if(event.type==='done') done=event;
  };
  for(;;) {
   const {value,done:finished}=await reader.read();
   if(finished) break;
   buffer+=decoder.decode(value,{stream:true});
   let i; while((i=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,i));buffer=buffer.slice(i+1);}
  }
  handle(buffer);
  const final=done as {status:number; data:any} | null;
  if(!final) throw new Error('The connection closed before the reply finished. Please retry.');
  if(final.status!==200) throw new Error(typeof final.data?.error === 'string' ? final.data.error : `The study service is unavailable (${final.status}). Please retry.`);
  report(key);
  return final.data;
 } catch(error) {
  report(key,`${label}: ${error instanceof Error ? error.message : 'Please retry.'}`);
  throw error;
 }
}
