import { useRef, useState } from 'react';
import { soundManager, type MusicTrack } from './game/sound';

const levels = Array.from({ length: 21 }, (_, index) => index * 5);
const buttonStyle = 'rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 font-semibold text-slate-100 hover:bg-slate-700';
const selectStyle = 'rounded-lg border border-slate-500 bg-slate-950 px-2 py-1.5 text-slate-100';

// Accept only public YouTube video links and construct the embed URL ourselves.
function youtubeVideoId(link: string): string | null {
  try {
    const url = new URL(link.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    let id: string | null = null;
    if (url.hostname === 'youtu.be') id = parts[0] ?? null;
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else if (['shorts', 'live', 'embed'].includes(parts[0])) id = parts[1] ?? null;
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function AudioSettings({ onBack }: { onBack: () => void }) {
  const [settings, setSettings] = useState(() => soundManager.getSettings());
  const [localLabel, setLocalLabel] = useState('');
  const [song, setSong] = useState('');
  const [service, setService] = useState('spotify');
  const [videoLink, setVideoLink] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoError, setVideoError] = useState('');
  const audioInput = useRef<HTMLInputElement>(null);

  async function choose(track: MusicTrack, file?: File) {
    if (track !== 'off') setVideoId(null);
    const success = await soundManager.chooseTrack(track, file);
    setSettings(soundManager.getSettings());
    setLocalLabel(file ? (success ? 'Your audio file is playing.' : 'This browser could not play the file.') : '');
  }

  function openSongSearch() {
    const query = song.trim();
    if (!query) return;
    const encoded = encodeURIComponent(query);
    const url = service === 'spotify' ? `https://open.spotify.com/search/${encoded}`
      : `https://music.youtube.com/search?q=${encoded}`;
    // Playback stays in the listener's signed-in music service.
    void choose('off');
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function loadVideo() {
    const id = youtubeVideoId(videoLink);
    if (!id) {
      setVideoError('Paste a YouTube or YouTube Music link to a single video.');
      return;
    }
    setVideoError('');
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
        <form className="grid gap-2 rounded-xl border border-slate-600 px-3 py-2" onSubmit={(event) => {
          event.preventDefault();
          openSongSearch();
        }}>
          <label className="grid gap-1 text-sm">Find a song or artist
            <input className={selectStyle} value={song} maxLength={120}
              onChange={(event) => setSong(event.target.value)} placeholder="Type a song or artist" />
          </label>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Music service" className={selectStyle} value={service}
              onChange={(event) => setService(event.target.value)}>
              <option value="spotify">Spotify</option>
              <option value="youtube">YouTube Music</option>
            </select>
            <button type="submit" disabled={!song.trim()} className={`${buttonStyle} disabled:opacity-45`}>Search in new tab</button>
          </div>
          <p className="text-xs text-slate-300">Start the song in your music service, then return and resume the game. Your ring chime setting stays the same.</p>
        </form>
        <section aria-label="In-app YouTube player" className="grid gap-2 rounded-xl border border-slate-600 px-3 py-2">
          <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault();
            loadVideo();
          }}>
            <label className="grid gap-1 text-sm">YouTube song link
              <input className={selectStyle} value={videoLink} maxLength={1024}
                onChange={(event) => { setVideoLink(event.target.value); setVideoError(''); }}
                placeholder="Paste a YouTube or YouTube Music link" />
            </label>
            <button type="submit" disabled={!videoLink.trim()} className={buttonStyle}>Load player</button>
          </form>
          {videoError && <p role="alert" className="text-sm text-amber-200">{videoError}</p>}
          {videoId && (
            <>
              <iframe key={videoId} title="YouTube song player"
                src={`https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1`}
                className="aspect-video min-h-[200px] w-full rounded-lg bg-black"
                allow="encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={buttonStyle} onClick={() => setVideoId(null)}>Close player</button>
                <a className="text-sky-200 underline" href={`https://www.youtube.com/watch?v=${videoId}`}
                  target="_blank" rel="noopener noreferrer">Open on YouTube</a>
              </div>
            </>
          )}
          <p className="text-xs text-slate-300">Press Play in the video. Some songs only play on YouTube. Closing this menu stops the player.</p>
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
