// Run with node --import tsx scripts/verify_score_queue.mjs
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { queueResults, pendingFor, startScoreRetries } from '../src/game/scoreQueue.ts';

const storage = new Map();
Object.defineProperty(globalThis, 'sessionStorage', {value:{
  getItem: key => storage.get(key),
  setItem: (key,value) => storage.set(key,value),
  removeItem: key => storage.delete(key),
}});
globalThis.window = Object.assign(new EventTarget(), { setInterval, clearInterval });
const requests = [];
let offline = true;
globalThis.fetch = async (url, options) => {
  assert.match(url, /on_conflict=match_id,seat/);
  const row = JSON.parse(options.body);
  requests.push(row);
  return new Response('', { status: offline && row.seat === 2 ? 503 : 201 });
};
const stop = startScoreRetries();
try {
  const results = ['Sky Panda', 'Echo-7'].map((nickname, index) => ({
    match: 'match-one', seat: index + 1, mode:'split', entry:{nickname,score:index * 6250},
  }));
  queueResults(results);
  queueResults(results);
  await settle();
  assert.deepEqual(requests.map(r => [r.nickname,r.score]), [['Sky Panda',0],['Echo-7',6250]]);
  assert.equal(pendingFor('match-one'),1);
  assert.equal(storage.size,1);
  queueResults([{...results[0],match:'match-two',mode:'solo',entry:{nickname:'Orbit',score:300}}]);
  await settle();
  assert.equal(pendingFor('match-two'),0);
  offline = false;
  window.dispatchEvent(new Event('online'));
  await settle();
  assert.deepEqual(requests.at(-1), requests[1]);
  assert.equal(requests.filter(r=>r.nickname==='Sky Panda').length,1);
  assert.equal(pendingFor('match-one'),0);
  assert.equal(storage.size,0);
  console.log('PASS named scores, zero points, offline retry and separate rounds');
} finally { stop(); }
