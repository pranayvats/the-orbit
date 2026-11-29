import { useEffect, useState } from 'react';
import { getFestivalScores, postFestivalScore, type FestivalMode, type FestivalScore } from './game/leaderboard';
import type { PlayerState } from './game/types';

const callsigns = ['Nova', 'Comet', 'Pulsar', 'Echo', 'Beacon', 'Quasar', 'Astro', 'Aster'];

export function FestivalResults({ match, mode, pilots }: {
  match: string;
  mode: FestivalMode;
  pilots: PlayerState[];
}) {
  const [posted, setPosted] = useState<number[]>([]);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [board, setBoard] = useState<FestivalScore[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getFestivalScores(mode, controller.signal).then((entries) => {
      setBoard(entries);
      setUnavailable(false);
    }).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => controller.abort();
  }, [mode, revision]);

  function publicName(seat: 1 | 2) {
    const token = match.slice((seat - 1) * 4, seat * 4);
    return `${callsigns[parseInt(token[0], 16) % callsigns.length]}-${token.toUpperCase()}`;
  }

  async function post(pilot: PlayerState) {
    setSending(true);
    setNotice('');
    const nickname = publicName(pilot.id);
    try {
      await postFestivalScore(match, pilot.id, mode, { nickname, score: pilot.score });
      setPosted((previous) => [...previous, pilot.id]);
      setNotice(`Score shared as ${nickname}.`);
      setRevision((previous) => previous + 1);
    } catch {
      setNotice('Score could not be shared. Try again in a moment.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mt-4 rounded-2xl border border-sky-400/30 bg-slate-950/80 p-4 text-left">
      <h3 className="font-display text-lg font-bold text-sky-200">Festival leaderboard</h3>
      <p className="mt-1 text-sm text-slate-300">Share a score on the presentation under a generated callsign.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {pilots.filter((pilot) => pilot.score > 0 && !posted.includes(pilot.id)).map((pilot) => (
          <button
            key={pilot.id}
            disabled={sending}
            onClick={() => void post(pilot)}
            className="rounded-lg border border-sky-400/40 px-3 py-2 text-sm font-semibold text-sky-100 hover:bg-sky-950 disabled:opacity-50"
          >
            Post P{pilot.id} score · {publicName(pilot.id)}
          </button>
        ))}
      </div>
      <p role="status" className="text-sm text-sky-200">{notice}</p>
      <p className="mt-2 text-sm text-slate-300">
        {unavailable ? 'Leaderboard is unavailable.'
          : board === null ? 'Loading top scores…'
            : board.length === 0 ? 'Be the first pilot on this board.'
              : board.map(({ nickname, score }, index) => `${index + 1}. ${nickname} · ${score}`).join('　')}
      </p>
    </section>
  );
}
