import { useEffect, useState } from 'react';
import { getFestivalScores, type FestivalMode, type FestivalScore } from './game/leaderboard';
import { pendingFor, queueResults } from './game/scoreQueue';
import type { PlayerState } from './game/types';

export function FestivalResults({ match, mode, pilots }: {
  match: string;
  mode: FestivalMode;
  pilots: PlayerState[];
}) {
  // This component is keyed by match. Snapshot the final scores once, since
  // the engine keeps emitting fresh HUD objects on the results screen.
  const [results] = useState(() => pilots.map(({ id, name, score }) => ({
    match, mode, seat: id, entry: { nickname: name, score },
  })));
  const [remaining, setRemaining] = useState<number | null>(null);
  const [board, setBoard] = useState<FestivalScore[] | null>(null);

  useEffect(() => {
    function update(event: Event) {
      if ((event as CustomEvent).detail === match) setRemaining(pendingFor(match));
    }
    window.addEventListener('orbit-score-update', update);
    queueResults(results);
    return () => window.removeEventListener('orbit-score-update', update);
  }, [match, results]);

  useEffect(() => {
    if (remaining !== 0) return;
    const controller = new AbortController();
    getFestivalScores(mode, controller.signal).then(setBoard).catch(() => setBoard([]));
    return () => controller.abort();
  }, [mode, remaining]);

  return (
    <section className="mt-4 rounded-2xl border border-sky-400/30 bg-slate-950/80 p-4 text-left">
      <h3 className="font-display text-lg font-bold text-sky-200">Festival leaderboard</h3>
      <p role="status" className="mt-1 text-sm text-sky-200">
        {remaining === null ? 'Posting scores…'
          : remaining ? 'Waiting for the leaderboard. We’ll retry automatically in this tab.'
          : results.map(({ entry }) => entry.nickname + ' · ' + entry.score + ' pts').join(' / ') + ' posted.'}
      </p>
      {board && board.length > 0 && (
        <p className="mt-2 text-sm text-slate-300">
          {board.map(({ nickname, score }, index) => `${index + 1}. ${nickname} · ${score}`).join('　')}
        </p>
      )}
    </section>
  );
}
