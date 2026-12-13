import { useState } from 'react';
import type { PlayerCount } from './game/types';

const NAME_LIMIT = 16;
const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const button = 'rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white hover:bg-slate-700';

type Names = [string, string];

export function PilotSetup({ names, count, editor, edit, save, close, launch, flightTest }: {
  names: Names;
  count: PlayerCount;
  editor: 0 | 1 | null;
  edit: (pilot: 0 | 1) => void;
  save: (pilot: 0 | 1, name: string) => void;
  close: () => void;
  launch: () => void;
  flightTest: boolean;
}) {
  const title = flightTest ? 'Flight test setup' : 'Match setup';
  return (
    <section className="my-auto w-full max-w-lg rounded-2xl border border-slate-600 bg-slate-950 p-5 sm:p-7" aria-label={title}>
      {editor !== null ? (
        <NameEditor key={editor} pilot={editor} name={names[editor]} close={close} save={(name) => save(editor, name)} />
      ) : (
        <div data-menu-scope="setup">
          <h2 className="font-display text-2xl font-bold">{title}</h2>
          <p className="my-3 text-sm text-slate-300">Choose a name or press Launch to fly.{count === 2 && ' Player 2 can press Cross on their controller to edit theirs.'}</p>
          <div className="grid gap-3">
            <button type="button" data-testid="edit-pilot-1" className={button} onClick={() => edit(0)}>
              Player 1 · {names[0] || 'Add name'}
            </button>
            {count === 2 && (
              <button type="button" data-testid="edit-pilot-2" className={button} onClick={() => edit(1)}>
                Player 2 · {names[1] || 'Add name'}
              </button>
            )}
          </div>
          {!flightTest && (
            <div className="my-4 grid gap-1 border-l-2 border-sky-400 pl-4 text-sm leading-6 text-slate-200">
              <p><b className="text-sky-300">+100</b> Fly through your glowing ring.</p>
              <p><b className="text-amber-300">+50</b> Collect a star or spacecraft target.</p>
              <p><b className="text-emerald-300">+150</b> Stay by a blinking satellite for 1 second.</p>
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" data-menu-back className={button} onClick={close}>Back</button>
            <button type="button" data-menu-default data-testid="launch-match" className="grow rounded-lg bg-sky-400 px-4 py-3 font-bold text-slate-950" onClick={launch}>Launch</button>
          </div>
          <p className="mt-4 text-xs text-slate-400">D-pad / Left stick · Cross select · Circle back</p>
        </div>
      )}
    </section>
  );
}

function NameEditor({ pilot, name, close, save }: {
  pilot: 0 | 1;
  name: string;
  close: () => void;
  save: (name: string) => void;
}) {
  const [draft, setDraft] = useState(name);
  const add = (character: string) => setDraft((value) => (value + character).slice(0, NAME_LIMIT));

  return (
    <form data-menu-scope="name" onSubmit={(event) => {
      event.preventDefault();
      save(draft.trim());
    }}>
      <h2 className="font-display text-xl font-bold">Player {pilot + 1} name</h2>
      <label className="mt-3 block text-sm text-slate-300">
        Pilot name
        <input
          className="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-lg text-white"
          placeholder={`Player ${pilot + 1}`}
          maxLength={NAME_LIMIT}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <div className="mt-4 grid grid-cols-6 gap-1.5" aria-label="On-screen keyboard">
        {KEYS.map((key, index) => (
          <button type="button" key={key} data-menu-default={index === 0 ? '' : undefined} className={button} onClick={() => add(key)}>{key}</button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => add(' ')}>Space</button>
        <button type="button" className={button} onClick={() => setDraft((value) => Array.from(value).slice(0, -1).join(''))}>Delete</button>
        <button type="button" className={button} data-menu-back onClick={close}>Cancel</button>
        <button type="submit" className="grow rounded-lg bg-sky-400 px-4 py-3 font-bold text-slate-950">Save name</button>
      </div>
      <p className="mt-4 text-xs text-slate-400">D-pad / Left stick · Cross type · Circle cancel</p>
    </form>
  );
}
