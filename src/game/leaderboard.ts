const endpoint = 'https://qmszdgytrkdysjoneshs.supabase.co/rest/v1/orbit_festival_scores';
const apiKey = 'sb_publishable_TjhQNof8Z4c58UrlTW02Zg_X_PKLsVq';

export type FestivalMode = 'solo' | 'split';
export interface FestivalScore {
  nickname: string;
  score: number;
}

export async function getFestivalScores(mode: FestivalMode, signal: AbortSignal): Promise<FestivalScore[]> {
  const url = `${endpoint}?select=nickname,score&mode=eq.${mode}&order=score.desc,posted_at.asc&limit=3`;
  const response = await fetch(url, { headers: { apikey: apiKey }, signal });
  if (!response.ok) throw new Error('Could not load scores');
  return response.json();
}

export async function postFestivalScore(match: string, seat: 1 | 2, mode: FestivalMode, entry: FestivalScore) {
  const response = await fetch(`${endpoint}?on_conflict=match_id,seat`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal,resolution=ignore-duplicates',
    },
    body: JSON.stringify({ match_id: match, seat, mode, ...entry }),
  });
  if (!response.ok) throw new Error('Could not post score');
}

export function newMatchId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
}
