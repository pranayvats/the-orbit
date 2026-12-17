import { postFestivalScore, type FestivalMode, type FestivalScore } from './leaderboard';

type Result = {
  match: string;
  seat: 1 | 2;
  mode: FestivalMode;
  entry: FestivalScore;
};

const pending = new Map<string, Result>();
const sending = new Set<string>();
const storageKey = 'orbit.pendingScores.v1';
const key = (result: Result) => result.match + ':' + result.seat;

// Keep only unsent public entries, including across a reload in the same tab.
function persist() {
  try {
    if (pending.size) sessionStorage.setItem(storageKey, JSON.stringify([...pending.values()]));
    else sessionStorage.removeItem(storageKey);
  } catch { /* Storage blocked. In-memory retries still work between rounds. */ }
}

export function queueResults(results: Result[]) {
  for (const result of results) pending.set(key(result), result);
  persist();
  flush();
}

export function pendingFor(match: string) {
  return [...pending.values()].filter(result => result.match === match).length;
}

function flush() {
  for (const [id, result] of pending) {
    if (sending.has(id)) continue;
    sending.add(id);
    const { match, seat, mode, entry } = result;
    // The server's (match_id, seat) key also covers lost acknowledgements.
    postFestivalScore(match, seat, mode, entry).then(() => {
      pending.delete(id);
      persist();
    }).catch(() => {
      // Leave only failed seats queued. The next timer or online event retries.
    }).finally(() => {
      sending.delete(id);
      window.dispatchEvent(new CustomEvent('orbit-score-update', { detail: match }));
    });
  }
}

export function startScoreRetries() {
  try {
    const entries = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    for (const entry of entries) pending.set(key(entry), entry);
  } catch { /* No recoverable queue. */ }
  flush();
  window.addEventListener('online', flush);
  const timer = window.setInterval(flush, 15000);
  return () => {
    window.removeEventListener('online', flush);
    window.clearInterval(timer);
  };
}
