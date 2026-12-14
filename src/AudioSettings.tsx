import { useRef, useState } from 'react';
import { soundManager, type MusicTrack } from './game/sound';

type SongResult = { id: string; title: string; artist: string };

const levels = Array.from({ length: 21 }, (_, index) => index * 5);
const buttonStyle = 'rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 font-semibold text-slate-100 hover:bg-slate-700';
const selectStyle = 'rounded-lg border border-slate-500 bg-slate-950 px-2 py-1.5 text-slate-100';

export function AudioSettings({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState(() => soundManager.getSettings());
  const [localLabel, setLocalLabel] = useState('');
  const [song, setSong] = useState('');
  const [results, setResults] = useState<SongResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoError, setVideoError] = useState('');
  const audioInput = useRef<HTMLInputElement>(null);

  async function choose(track: MusicTrack, file?: File) {
    if (track !== 'off') setVideoId(null);
    const success = await soundManager.chooseTrack(track, file);
    setSettings(soundManager.getSettings());
    setLocalLabel(file ? (success ? 'Your audio file is playing.' : 'This browser could not play the file.') : '');
  }

  async function searchSongs() {
    const query = song.trim();
    if (!query || searching) return;
    setSearching(true);
    setVideoError('');
    setResults([]);
    try {
      const response = await fetch(`/api/music-search?q=${encodeURIComponent(query)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Search is unavailable right now.');
      setResults(data.results);
      if (!data.results.length) setVideoError('No playable matches. Try adding the artist name.');
    } catch (error) {
      setVideoError(error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'Song search is unavailable right now.');
    } finally {
      setSearching(false);
    }
  }

  function playSong(id: string) {
    void choose('off');
    setVideoId(id);
  }

  return (
    <div data-testid="audio-settings">
      <h2 className="font-display text-center text-2xl font-bold text-white">Music & sound</h2>
      <div className="mt-4 grid gap-2">
        <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-800/70 px-3 py-2">
          Soundtrack
          <select aria-label="Soundtrack" data-menu-default value={settings.track} onChange={(event) => void choose(event.target.value as MusicTrack)} className={selectStyle}>
            <option value="trail">Star Trail</option>
            <option value="pulse">Orbit Pulse</option>
            <option value="off">Off</option>
            {settings.track === 'local' && <option value="local" disabled>Your audio file</option>}
          </select>
        </label>
        <input ref={audioInput} type="file" accept="audio/*" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void choose('local', file);
          event.target.value = '';
        }} />
        <button className={buttonStyle} onClick={() => audioInput.current?.click()}>Play an audio file</button>
        <section aria-label="Song search and player" className="grid gap-2 rounded-xl border border-slate-600 px-3 py-2">
          <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault();
            void searchSongs();
          }}>
            <label className="grid gap-1 text-sm">Find a song or artist
              <input className={selectStyle} value={song} maxLength={120}
                onChange={(event) => setSong(event.target.value)} placeholder="Type a song or artist" />
            </label>
            <button type="submit" disabled={searching || !song.trim()} className={buttonStyle}>
              {searching ? 'Searching…' : 'Search songs'}
            </button>
          </form>
          {!!results.length && (
            <ul aria-label="Song results" className="grid max-h-48 gap-1 overflow-y-auto p-1">
              {results.map(({ id, title, artist }) => (
                <li key={id}>
                  <button type="button" className={`${buttonStyle} w-full text-left`}
                    aria-pressed={id === videoId} onClick={() => playSong(id)}>
                    {title}<span className="block text-xs text-slate-300">{artist}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {videoError && <p role="alert" className="text-sm text-amber-200">{videoError}</p>}
          {videoId && (
            <>
              <iframe key={videoId} title="YouTube song player"
                src={`https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&autoplay=1`}
                className="aspect-video min-h-[200px] w-full rounded-lg bg-black"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={buttonStyle} onClick={() => setVideoId(null)}>Close player</button>
                <a className="text-sky-200 underline" href={`https://www.youtube.com/watch?v=${videoId}`}
                  target="_blank" rel="noopener noreferrer">Open on YouTube</a>
              </div>
            </>
          )}
          <p className="text-xs text-slate-300">Choose a result to load the player. If playback does not start, press Play in the video. Closing this menu stops the song.</p>
        </section>
        {localLabel && <p role="status" className="text-sm text-slate-200">{localLabel}</p>}
        {([
          ['music', 'Music'],
          ['effects', 'Flight effects'],
          ['ring', 'Ring chimes'],
        ] as const).map(([channel, label]) => (
          <label key={channel} className="flex items-center justify-between rounded-xl bg-slate-800/70 px-3 py-2">
            {label}
            <select aria-label={label} value={settings[channel]} className={selectStyle} onChange={(event) => {
              soundManager.setMix(channel, Number(event.target.value));
              setSettings(soundManager.getSettings());
            }}>
              {levels.map((level) => <option key={level} value={level}>{level}%</option>)}
            </select>
          </label>
        ))}
        <button className={buttonStyle} onClick={() => {
          soundManager.setMix('effects', 0);
          soundManager.setMix('ring', 85);
          setSettings(soundManager.getSettings());
        }}>Music + ring chimes</button>
        <button className={buttonStyle} data-menu-back onClick={onBack}>Back</button>
      </div>
      <p className="mt-3 text-center text-xs text-slate-300">D-pad left / right to change a setting · Circle to go back</p>
    </div>
  );
}
