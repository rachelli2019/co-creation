// Explicit opt-in: creates a synthetic researcher session on the live Prolific app.
// No model calls or participant-session changes. Retains labeled test records.
// TEST_STUDY_URL=https://DEPLOYMENT node tests/hosted-brainstorm-smoke.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {database} from '../server/study-auth.mjs';
const env=Object.fromEntries(readFileSync('.env.local','utf8').split('\n').filter(l=>/^[A-Z_]+=/.test(l)).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1).replace(/^"|"$/g,'')]));
const base=process.env.TEST_STUDY_URL;
assert.ok(base?.startsWith('https://'),'Set TEST_STUDY_URL explicitly');
let cookie='',sessionId;
async function call(body,expected=200) {
 const response=await fetch(`${base}/api/study`,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({...body,...(sessionId?{sessionId}:{})}),signal:AbortSignal.timeout(30000)});
 if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
 assert.equal(response.status,expected,`HTTP status for ${body.action}`);
 const data=await response.json();if(data.sessionId)sessionId=data.sessionId;return data;
}
async function rows(path) {const response=await database(env,path);assert.equal(response.ok,true);return response.json();}
const hex=()=>crypto.randomUUID().replaceAll('-','');
await call({action:'start',prolificId:'ffffffff'+hex().slice(0,16),prolificSessionId:hex().slice(0,24)});
const session=(await rows(`sessions?id=eq.${sessionId}&select=test_session,data_kind,prolific_id`))[0];
assert.equal(session.test_session,true);assert.equal(session.data_kind,'test');assert.ok(session.prolific_id.startsWith('ffffffff'));
await call({action:'phase',phase:'brainstorm'});
const stream_id=crypto.randomUUID();let sequence=0;
const items=['quick_ideas','main_char','setting','conflict','resolution','plot'].flatMap(target=>[
 ['checkpoint',{text:'',offsetUnit:'UTF-16'}],['keydown',{key:'a',code:'KeyA'}],['edit',{start:0,deleted:'',inserted:'a',length:1,offsetUnit:'UTF-16'}],['keyup',{key:'a',code:'KeyA'}]
].map(([type,payload])=>({event_id:crypto.randomUUID(),stream_id,sequence:++sequence,client_at:new Date().toISOString(),elapsed_ms:sequence,phase:'brainstorm',target,type,payload,version:1})));
await call({action:'events',items});
await call({action:'events',items}); // Retry must not duplicate records.
await call({action:'events',items:[{...items[0],event_id:crypto.randomUUID(),target:'unrelated-field'}]},400);
const saved=await rows(`interaction_events?session_id=eq.${sessionId}&stream_id=eq.${stream_id}&order=sequence`);
assert.equal(saved.length,items.length);
for(const [i,row] of saved.entries())for(const field of ['event_id','phase','target','type','payload'])assert.deepEqual(row[field],items[i][field]);
console.log(JSON.stringify({verifiedAt:new Date().toISOString(),base,sessionId,dataKind:session.data_kind,eventsSaved:saved.length,retryDeduplication:true,unrelatedFieldRejected:true}));
