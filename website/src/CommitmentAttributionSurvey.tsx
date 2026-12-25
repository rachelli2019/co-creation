import {useEffect, useRef, useState} from 'react';
import {recallApi} from './recallApi';
import {useSessionDraft} from './useSessionDraft';
import {COMMITMENT_INTRO, COMMITMENT_OPTIONS, COMMITMENT_QUESTION} from './commitmentQuestions';
import type {CommitmentAttribution, CommitmentQuestion, CommitmentResponseId} from './commitmentQuestions';

type State = {status: 'loading' | 'pending' | 'missing'} | {status: 'ready'; questions: CommitmentQuestion[]; simulated?: boolean} | {status: 'unavailable'; reason: string} | {status: 'submitted'; attribution: CommitmentAttribution};
export default function CommitmentAttributionSurvey({sessionId, generationId, preview, onSubmit}: {
  sessionId: string | null; generationId: string; preview: boolean; onSubmit: (attribution: CommitmentAttribution)=>Promise<void>;
}) {
  const [state, setState] = useState<State>({status:'loading'});
  const [answers, setAnswers] = useSessionDraft<Record<string, CommitmentResponseId>>(!preview && sessionId ? `${sessionId}:commitment-attribution:${generationId}` : null, {});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const preparing = useRef(false);
  useEffect(() => {window.scrollTo(0,0);}, []);
  useEffect(() => {
    let disposed = false, running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (running || disposed) return;
      running = true;
      try {
        const result = await recallApi({action:'commitment_questions', sessionId, id:generationId, preview}) as State;
        if (disposed) return;
        setState(result); setError('');
        // The survey normally starts extraction earlier; this recovers a missed start after a reload.
        if (result.status === 'missing' && !preparing.current) {
          preparing.current = true;
          void recallApi({action:'prepare_commitments',sessionId,id:generationId,preview}).catch(()=>{}).finally(()=>{preparing.current=false;});
        }
        if (result.status === 'pending' || result.status === 'missing') timer=setTimeout(poll,3000);
      } catch (e) {
        if (!disposed) {setError(e instanceof Error ? e.message : 'Could not load idea questions. Please retry.'); timer=setTimeout(poll,5000);}
      } finally {running=false;}
    };
    void poll();
    return () => {disposed=true; clearTimeout(timer);};
  }, [sessionId,generationId,preview,reload]);
  const ready = state.status === 'ready';
  const unavailable = state.status === 'unavailable' || (ready && !state.questions.length);
  const canSubmit = state.status === 'submitted' || unavailable || (ready && state.questions.every(q=>answers[q.id] !== undefined));
  async function submit() {
    if (!canSubmit || saving) return;
    setSaving(true); setError('');
    try {
      let attribution: CommitmentAttribution;
      if (state.status === 'submitted') attribution=state.attribution;
      else {
        const result=await recallApi({action:'submit_commitments',sessionId,id:generationId,preview,unavailable,answers:ready && !unavailable ? state.questions.map(q=>({commitmentId:q.id,response:answers[q.id]})) : []});
        attribution=result.attribution;
        setState({status:'submitted',attribution});
      }
      await onSubmit(attribution);
    } catch(e) {setError(e instanceof Error ? e.message : 'Could not save your responses. Please retry.');}
    finally {setSaving(false);}
  }
  return <div className="min-h-screen bg-gray-50 py-8 px-4"><main className="max-w-3xl mx-auto bg-white rounded-2xl p-6 sm:p-8 shadow">
    <h1 className="text-2xl font-semibold mb-3">Ideas in your story</h1>
    {ready && !unavailable && <>
      <p className="text-gray-600 mb-8">{COMMITMENT_INTRO}</p>
      {state.simulated && <p className="p-3 mb-6 rounded bg-amber-50 text-sm">Local preview: these are example ideas for testing the layout.</p>}
      <div className="space-y-7">{state.questions.map((q,i)=><fieldset key={q.id} className="border-b border-gray-200 pb-7 last:border-0">
        <legend className="text-gray-900 mb-3"><span className="block mb-2">{i+1}. In your final story: {q.commitment}</span><strong>{COMMITMENT_QUESTION}</strong></legend>
        <div className="space-y-2">{COMMITMENT_OPTIONS.map(option=><label key={option.id} className={`flex items-start gap-3 cursor-pointer rounded-lg border p-3 ${answers[q.id]===option.id?'border-indigo-600 bg-indigo-50':'border-gray-300'}`}>
          <input type="radio" name={`commitment_${q.id}`} value={option.id} className="mt-1 shrink-0" checked={answers[q.id]===option.id} onChange={()=>setAnswers(a=>({...a,[q.id]:option.id}))}/><span>{option.text}</span>
        </label>)}</div>
      </fieldset>)}</div>
    </>}
    {unavailable && <p className="text-gray-600">The final idea questions could not be prepared. You can finish the study; this will not affect your quiz bonus.</p>}
    {['loading','pending','missing'].includes(state.status) && <p role="status" className="text-gray-600">Preparing the final questions about your story…</p>}
    {state.status==='submitted' && <p className="text-gray-600">Your idea responses have been saved.</p>}
    {error && <div className="mt-6"><p role="alert" className="text-red-700">{error}</p><button className="border rounded-lg px-4 py-2 mt-2" onClick={()=>setReload(n=>n+1)}>Reload questions</button></div>}
    <div className="flex justify-end mt-8"><button className="bg-black text-white rounded-lg px-5 py-2 disabled:bg-gray-300" disabled={!canSubmit || saving} onClick={submit}>{saving?'Saving…':unavailable || state.status==='submitted'?'Finish study':'Submit responses'}</button></div>
    {ready && !unavailable && !canSubmit && <p className="text-sm text-gray-500 mt-3">Please answer every question to continue.</p>}
  </main></div>;
}
