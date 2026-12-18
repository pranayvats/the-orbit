import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronUp,
  Flag,
  Gamepad2,
  Keyboard,
  Navigation,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Sliders,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameEngine, MATCH_DURATION_SECONDS } from './game/GameEngine';
import { navigateMenu } from './menuNavigation';
import { PilotSetup, readyToFly } from './PilotSetup';
import { AudioSettings } from './AudioSettings';
import { startScoreRetries } from './game/scoreQueue';
import { FestivalResults } from './FestivalResults';
import { GRAPHICS_PRESETS, readGraphicsPreset, saveGraphicsPreset, type GraphicsPreset } from './game/graphics';
import { soundManager } from './game/sound';
import type {
  HudSnapshot,
  MenuNavigationInput,
  PlayerCount,
  PlayerState,
} from './game/types';

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

type PauseSubView = 'main' | 'audio' | 'controls' | 'confirm-exit' | 'confirm-restart';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [selectedPlayers, setSelectedPlayers] = useState<PlayerCount>(1);
  const [showControlsBar, setShowControlsBar] = useState(false);
  const [pauseSubView, setPauseSubView] = useState<PauseSubView>('main');
  const [setup, setSetup] = useState<'mission' | 'flight-test' | null>(null);
  const [editor, setEditor] = useState<0 | 1 | null>(null);
  const [names, setNames] = useState<[string, string]>(['', '']);
  const [videoId, setVideoId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const sharedMenuAwake = useRef(false);
  const namesRef = useRef({ setup, editor, selectedPlayers });
  const [contextLost, setContextLost] = useState(false);
  const [graphicsPreset, setGraphicsPreset] = useState(readGraphicsPreset);
  const initialGraphics = useRef(graphicsPreset);

  function updateGraphics(preset: GraphicsPreset) {
    setGraphicsPreset(preset);
    saveGraphicsPreset(preset);
    engineRef.current?.setGraphicsPreset(preset);
  }

  useEffect(() => {
    if (hud?.mode === 'menu') setShowControlsBar(false);
  }, [hud?.mode]);

  useEffect(startScoreRetries, []);

  const menuScreen = contextLost ? 'recovery'
    : hud?.paused ? `pause-${pauseSubView}`
    : hud?.mode === 'results' ? 'results'
    : setup ? (editor === null ? 'setup' : 'name')
    : hud?.mode === 'menu' ? 'main' : null;

  useEffect(() => {
    namesRef.current = { setup, editor, selectedPlayers };
  }, [setup, editor, selectedPlayers]);

  function closeSetup() {
    if (editor !== null) setEditor(null);
    else { setNames(['', '']); setSetup(null); }
  }

  function saveName(pilot: 0 | 1, name: string) {
    setNames((current) => pilot === 0 ? [name, current[1]] : [current[0], name]);
    setEditor(null);
  }

  function beginRound() {
    engineRef.current?.returnToMenu();
    setNames(['', '']);
    setEditor(null);
    setSetup('mission');
  }

  function launch() {
    if (setup === 'mission' && !readyToFly(names, selectedPlayers)) return;
    engineRef.current?.setPilotNames(...names);
    if (setup === 'flight-test') engineRef.current?.startFlightTest(selectedPlayers);
    else engineRef.current?.startMissionMatch(selectedPlayers);
    setNames(['', '']);
    setSetup(null);
  }

  useEffect(() => {
    if (!hud?.paused) setPauseSubView('main');
  }, [hud?.paused]);

  useEffect(() => {
    if (!menuScreen) return;
    const scope = rootRef.current?.querySelector<HTMLElement>('[data-menu-scope]');
    scope?.querySelector<HTMLElement>('[data-menu-default]')?.focus({ preventScroll: menuScreen === 'main' });
  }, [menuScreen]);

  const handleMenuNav = useCallback((pads: [MenuNavigationInput, MenuNavigationInput], first: boolean, second: boolean) => {
    const firstActive = Object.values(pads[0]).some(Boolean);
    const secondActive = Object.values(pads[1]).some(Boolean);
    if (!firstActive && !secondActive) return;
    const { setup, editor, selectedPlayers } = namesRef.current;
    const scope = rootRef.current?.querySelector<HTMLElement>('[data-menu-scope]');
    if (first && second && setup && editor === null && selectedPlayers === 2 && pads[1].confirm && !firstActive) {
      setEditor(1);
      return;
    }
    const wakingWithSecond = !sharedMenuAwake.current && scope?.dataset.menuScope === 'main' && !firstActive;
    sharedMenuAwake.current = true;
    const slot = (editor === 1 && second) || !first || wakingWithSecond ? 1 : 0;
    if (scope && navigateMenu(scope, pads[slot], (delta) => {
      const slider = scope.querySelector<HTMLInputElement>('[data-menu-volume]');
      if (slider) engineRef.current?.setVolume(Number(slider.value) + delta);
    })) soundManager.playMenuMove();
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let engine: GameEngine;
    try {
      engine = new GameEngine(
        container,
        setHud,
        setContextLost,
        handleMenuNav,
        initialGraphics.current,
      );
    } catch (error) {
      console.error('ORBIT could not initialize its renderer', error);
      setContextLost(true);
      return;
    }
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleMenuNav]);

  const handleSelectPlayers = (count: PlayerCount) => {
    setSelectedPlayers(count);
    engineRef.current?.setPlayerCount(count);
  };

  const isSinglePlayer = hud?.playerCount === 1;

  return (
    <div ref={rootRef} className="relative w-screen h-dvh overflow-hidden bg-slate-950 text-white">
      {videoId && (
        <aside aria-label="Now playing" className="absolute bottom-3 right-3 z-[70] w-[min(18rem,calc(100%_-_1.5rem))] rounded-xl border border-slate-600 bg-slate-950 p-2 shadow-xl">
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span>Now playing</span>
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
              onClick={() => setVideoId(null)}>Stop music</button>
          </div>
          <iframe key={videoId} title="YouTube song player"
            src={`https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&autoplay=1`}
            className="h-[200px] w-full rounded-md bg-black"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation" />
        </aside>
      )}
      {/* Dedicated Three.js Full-Screen / Split-Screen WebGL Viewport */}
      <div
        ref={mountRef}
        data-testid="webgl-viewport"
        className="absolute inset-0 w-full h-full"
      />

      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6">
          <div data-menu-scope="recovery" className="max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center">
            <h2 className="font-display text-xl font-bold text-amber-400">
              Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Waiting for the browser to restore 3D rendering. Reload the game if this screen stays open.
            </p>
            <button
              data-menu-default
              onClick={() => window.location.reload()}
              className="mt-4 rounded-xl bg-sky-500 px-5 py-2.5 font-semibold text-slate-950 hover:bg-sky-400"
            >
              Reload Game
            </button>
            <a href="/compatibility.html" className="mt-3 block text-sm text-sky-300 underline">Open browser compatibility mode</a>
          </div>
        </div>
      )}

      {/* Main Menu with Player-Count Selection */}
      {hud?.mode === 'menu' && !setup && !contextLost && (
        <div className="hangar">
          <div data-menu-scope="main" className="launch-pad">
            <header>
              <h1 className="font-display">ORBIT<span>ISS RESCUE</span></h1>
              <p className="credit">Made by Pranay Vats · 8th Grade</p>
            </header>
            <ControllerGuide />
            <div className="pilot-count">
              <button data-testid="select-1p-btn" aria-pressed={selectedPlayers === 1}
                onClick={() => handleSelectPlayers(1)}>
                <User /> <span>1 Player<small>Solo · Crew Dragon</small></span>
              </button>
              <button data-testid="select-2p-btn" aria-pressed={selectedPlayers === 2}
                onClick={() => handleSelectPlayers(2)}>
                <Users /> <span>2 Players<small>Split screen · vs Orion</small></span>
              </button>
            </div>

            {/* Live Controller Status */}
            <div
              className={`grid grid-cols-1 gap-3 ${
                selectedPlayers === 2 ? 'sm:grid-cols-2' : ''
              }`}
            >
              <ControllerCard player={hud.p1} accentClass="border-sky-500/50" />
              {selectedPlayers === 2 && (
                <ControllerCard player={hud.p2} accentClass="border-amber-500/50" />
              )}
            </div>

            {selectedPlayers === 2 && hud.missingSecondController && (
              <div
                role="alert"
                data-testid="missing-controller-warning"
                className="flex items-center gap-3 rounded-xl border border-amber-500/50 bg-amber-950/75 px-4 py-1.5 text-sm text-amber-200"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
                <span>{hud.controllerWarning}</span>
              </div>
            )}

            {/* Big Friendly Mode Buttons */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                data-menu-default data-testid="start-mission-btn"
                onClick={beginRound}
                className="flex min-h-17 items-center gap-3 rounded-xl bg-sky-300 px-4 py-3 text-left text-slate-950 shadow-lg transition hover:bg-sky-200 active:scale-[0.98]"
              >
                <Trophy className="h-6 w-6 shrink-0" />
                <span>
                  <span className="block font-display text-sm font-bold">Rescue match</span>
                  <span className="block text-xs font-semibold">{MATCH_DURATION_SECONDS} seconds · Play now</span>
                </span>
              </button>

              <button
                data-testid="start-flight-test-btn"
                onClick={() => setSetup('flight-test')}
                className="flex min-h-17 items-center gap-3 rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-left text-slate-100 transition hover:border-sky-400 hover:bg-slate-800 active:scale-[0.98]"
              >
                <Rocket className="h-6 w-6 shrink-0 text-sky-300" />
                <span>
                  <span className="block font-display text-sm font-bold">Flight Test</span>
                  <span className="block text-xs text-slate-300">Practise without a timer</span>
                </span>
              </button>
            </div>

            
            <label className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/75 px-3 py-2 text-sm text-slate-200">
              <span>Graphics quality</span>
              <select
                value={graphicsPreset}
                onChange={(event) => updateGraphics(event.target.value as GraphicsPreset)}
                className="rounded-md border border-slate-600 bg-slate-950 px-3 py-1.5"
              >
                {GRAPHICS_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>{preset === 'ultra' ? 'Ultra · Cinematic' : preset}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {hud?.mode === 'menu' && setup && !contextLost && (
        <div className="absolute inset-0 z-20 flex items-start justify-center overflow-y-auto bg-slate-950/70 p-4">
          <PilotSetup
            names={names}
            count={selectedPlayers}
            editor={editor}
            edit={setEditor}
            save={saveName}
            close={closeSetup}
            launch={launch}
            flightTest={setup === 'flight-test'}
          />
        </div>
      )}

      {/* Active In-Game HUD (1P Full-Screen OR 2P Split-Screen) */}
      {hud && (hud.mode === 'flight-test' || hud.mode === 'mission') && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
          {hud.launchRemaining > 0 && !hud.paused && (
            <div data-testid="launch-countdown" className="absolute inset-0 z-10 grid place-items-center">
              <div className="rounded-3xl border border-sky-400/60 bg-slate-950/90 px-10 py-5 text-center">
                <p className="font-display text-xl font-bold text-sky-100">You fly forward automatically. Aim for the diamond!</p>
                <span className="font-mono-hud text-6xl font-bold text-white">{Math.ceil(hud.launchRemaining)}</span>
              </div>
            </div>
          )}
          {/* Split-Screen Center Divider (2P ONLY) */}
          {!isSinglePlayer && (
            <div
              data-testid="split-screen-divider"
              className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-slate-200/35"
            />
          )}

          <div>
            {/* Center Shared Timer & Quick Actions */}
            <div className="mission-clock pointer-events-auto mx-auto mt-2 flex w-fit max-w-[95%] flex-wrap items-center justify-center gap-3 rounded-xl border border-sky-300/60 bg-slate-950/95 px-4 py-2 shadow-[0_4px_24px_rgba(0,0,0,.45)]">
              <span className="text-sm font-bold text-sky-100">
                {hud.mode === 'mission' ? 'RESCUE MATCH' : 'FLIGHT TEST'}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                data-testid="flight-timer"
                aria-label={hud.mode === 'mission' ? `Time remaining ${formatTimer(hud.timeRemaining)}` : `Elapsed time ${formatTimer(hud.elapsed)}`}
                className={`font-mono-hud text-2xl font-bold tabular-nums tracking-wide ${
                  hud.mode === 'mission' && hud.timeRemaining <= 10
                    ? 'text-amber-400'
                    : 'text-white'
                }`}
              >
                {hud.mode === 'mission'
                  ? formatTimer(hud.timeRemaining)
                  : formatTimer(hud.elapsed)}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              {hud.mode === 'flight-test' && (
                <button
                  data-testid="switch-to-mission-btn"
                  onClick={beginRound}
                  className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Start Rescue Match
                </button>
              )}
              <button
                data-testid="hud-pause-btn"
                onClick={() => engineRef.current?.togglePause()}
                title="PAUSE (OPTIONS / ESC)"
                className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                {hud.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span>Pause</span>
              </button>
            </div>
            {hud.mode === 'mission' && (
              <div aria-hidden="true" className="mx-auto mt-1 h-1 w-32 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full origin-left rounded-full ${hud.timeRemaining <= 10 ? 'bg-amber-400' : 'bg-sky-400'}`}
                  style={{ transform: `scaleX(${hud.timeRemaining / MATCH_DURATION_SECONDS})` }}
                />
              </div>
            )}

            {/* Top HUD Row */}
            {isSinglePlayer ? (
              <div className="flex items-start justify-start">
                <PlayerHudPanel
                  player={hud.p1}
                  isMission={hud.mode === 'mission'}
                  eventText={hud.eventP1}
                  side="left"
                  singlePlayer={true}
                  onToggleCamera={() => engineRef.current?.toggleCamera(1)}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 items-start">
                <PlayerHudPanel
                  player={hud.p1}
                  isMission={hud.mode === 'mission'}
                  eventText={hud.eventP1}
                  side="left"
                  singlePlayer={false}
                  onToggleCamera={() => engineRef.current?.toggleCamera(1)}
                />
                <PlayerHudPanel
                  player={hud.p2}
                  isMission={hud.mode === 'mission'}
                  eventText={hud.eventP2}
                  side="right"
                  singlePlayer={false}
                  onToggleCamera={() => engineRef.current?.toggleCamera(2)}
                />
              </div>
            )}

            {/* Missing 2nd Controller Warning (2P ONLY) */}
            {!isSinglePlayer && hud.missingSecondController && (hud.p1.controller.connected || hud.p2.controller.connected) && (
              <div
                role="alert"
                data-testid="missing-controller-warning"
                className="pointer-events-none mx-auto mt-1 flex max-w-xl items-center gap-2 rounded-xl border border-amber-500/60 bg-amber-950/90 px-4 py-2 text-xs font-medium text-amber-200 shadow-lg"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{hud.controllerWarning}</span>
              </div>
            )}

          </div>

          {hud.mode === 'mission' && (
            <div className={`pointer-events-none absolute inset-0 grid ${isSinglePlayer ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <OffscreenWaypoint split={!isSinglePlayer} learning={hud.timeRemaining > 75 && hud.launchRemaining <= 0} player={hud.p1} />
              {!isSinglePlayer && <OffscreenWaypoint split={!isSinglePlayer} learning={hud.timeRemaining > 75 && hud.launchRemaining <= 0} player={hud.p2} />}
            </div>
          )}

          {/* Center Crosshair Reticle(s) */}
          {isSinglePlayer ? (
            <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="h-7 w-7 rounded-full border border-sky-400/45" />
            </div>
          ) : (
            <>
              <div className="pointer-events-none absolute top-1/2 left-1/4 -translate-x-1/2 -translate-y-1/2">
                <div className="h-6 w-6 rounded-full border border-sky-400/45" />
              </div>
              <div className="pointer-events-none absolute top-1/2 left-3/4 -translate-x-1/2 -translate-y-1/2">
                <div className="h-6 w-6 rounded-full border border-amber-400/45" />
              </div>
            </>
          )}

          {/* Bottom Control Guide Dock */}
          <div className="pointer-events-auto flex flex-col items-center pb-2">
            <button
              aria-expanded={showControlsBar}
              aria-controls="flight-controls-dock"
              onClick={() => setShowControlsBar((v) => !v)}
              className="mb-1 rounded-t-lg border border-b-0 border-slate-700 bg-slate-900/90 px-3 py-1.5 text-sm font-bold text-slate-200 hover:text-white"
            >
              {showControlsBar ? 'Hide Controls' : 'Show Controls'}
            </button>
            {showControlsBar && (
              <div id="flight-controls-dock" className={`grid w-[96%] max-w-5xl gap-2 rounded-xl border border-slate-700 bg-slate-950/95 p-2 text-sm shadow-lg lg:text-base ${isSinglePlayer ? '' : 'sm:grid-cols-2'}`}>
                <QuickControls player={hud.p1} />
                {!isSinglePlayer && <QuickControls player={hud.p2} />}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Pause Menu (Options on Either Controller or Escape on Keyboard) */}
      {hud?.paused && !contextLost && (
        <div
          data-testid="pause-menu"
          data-menu-scope={menuScreen}
          className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-slate-950/80 p-4"
        >
          <div className="my-auto w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl sm:p-8">
            {pauseSubView === 'main' && (
              <div>
                <div className="text-center">
                  <p className="text-xs font-semibold tracking-widest text-sky-400">
                    {hud.p1.name}{!isSinglePlayer && ` · ${hud.p2.name}`}
                  </p>
                  <h2 className="font-display mt-1 text-3xl font-extrabold text-white">
                    PAUSED
                  </h2>
                </div>

                <div className="mt-6 flex flex-col gap-3">
                  {/* 1. Resume */}
                  <button
                    data-testid="pause-resume-btn"
                    data-menu-default
                    data-menu-back
                    onClick={() => engineRef.current?.setPaused(false)}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl px-6 py-3.5 font-display text-base font-bold transition bg-sky-500 text-slate-950 hover:bg-sky-400"
                  >
                    <Play className="h-5 w-5" />
                    Resume
                  </button>

                  {/* 2. Volume Slider (0% - 100%) */}
                  <div
                    data-testid="pause-volume-row"
                    className="rounded-2xl border p-4 transition border-slate-700 bg-slate-950/70"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-display text-sm font-bold text-white">
                        {hud.volume === 0 ? (
                          <VolumeX className="h-5 w-5 text-slate-400" />
                        ) : (
                          <Volume2 className="h-5 w-5 text-sky-400" />
                        )}
                        Volume
                      </span>
                      <span
                        data-testid="volume-value"
                        className="font-mono-hud text-base font-bold text-sky-300"
                      >
                        {hud.volume}%
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <button
                        data-testid="volume-down-btn"
                        data-native-only
                        aria-label="Decrease volume"
                        onClick={() =>
                          engineRef.current?.setVolume(Math.max(0, hud.volume - 10))
                        }
                        className="rounded-xl bg-slate-700 px-3 py-1.5 font-bold text-white hover:bg-slate-600"
                      >
                        −
                      </button>
                      <input
                        data-testid="volume-slider"
                        data-menu-item
                        data-menu-volume
                        aria-label="Volume"
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={hud.volume}
                        onChange={(e) =>
                          engineRef.current?.setVolume(Number(e.target.value))
                        }
                        className="h-3 w-full cursor-pointer accent-sky-400"
                      />
                      <button
                        data-testid="volume-up-btn"
                        data-native-only
                        aria-label="Increase volume"
                        onClick={() =>
                          engineRef.current?.setVolume(Math.min(100, hud.volume + 10))
                        }
                        className="rounded-xl bg-slate-700 px-3 py-1.5 font-bold text-white hover:bg-slate-600"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* 3. Controls */}
                  <button
                    data-testid="pause-controls-btn"
                    onClick={() => setPauseSubView('controls')}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl border px-6 py-3.5 font-display text-base font-bold transition border-slate-700 bg-slate-800 text-white hover:bg-slate-700"
                  >
                    <Sliders className="h-5 w-5" />
                    Controls
                  </button>

                  {/* 4. Restart Match */}
                  <button
                    data-testid="pause-restart-btn"
                    onClick={() => setPauseSubView('confirm-restart')}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl border px-6 py-3.5 font-display text-base font-bold transition border-slate-700 bg-slate-800 text-white hover:bg-slate-700"
                  >
                    <RotateCcw className="h-5 w-5" />
                    Restart Match
                  </button>

                  <button
                    data-testid="pause-audio-btn"
                    onClick={() => setPauseSubView('audio')}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl border border-slate-700 bg-slate-800 px-6 py-3.5 font-display text-base font-bold hover:bg-slate-700"
                  >
                    <Volume2 className="h-5 w-5" /> Music & sound
                  </button>

                  {/* 5. Exit to Main Menu */}
                  <button
                    data-testid="pause-exit-btn"
                    onClick={() => setPauseSubView('confirm-exit')}
                    className="flex w-full items-center justify-center gap-3 rounded-2xl border px-6 py-3.5 font-display text-base font-bold transition border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                  >
                    Exit to Main Menu
                  </button>
                </div>

                <p className="mt-4 text-center text-xs text-slate-400">
                  D-pad / Left stick · Cross select · Circle back · Options resume
                </p>
              </div>
            )}

            {pauseSubView === 'audio' && <AudioSettings videoId={videoId} setVideoId={setVideoId} onBack={() => setPauseSubView('main')} />}

            {pauseSubView === 'controls' && (
              <div data-testid="pause-controls-view">
                <h2 className="font-display text-center text-2xl font-bold text-white">
                  Flight Controls
                </h2>
                <div className="mt-5 space-y-4">
                  <ControlsTable title="DualShock 4" bindings={[
                    ['Steer / look', 'Left stick / Right stick'],
                    ['Boost / brake', 'R2 / L2'],
                    ['Roll', 'L1 / R1'],
                    ['Camera / pause', 'Triangle / Options'],
                  ]} />
                  <ControlsTable title={`${hud.p1.name} · Keyboard`} bindings={keyboardControls[1]} />
                  {!isSinglePlayer && (
                    <ControlsTable title={`${hud.p2.name} · Keyboard`} bindings={keyboardControls[2]} />
                  )}
                </div>
                <button
                  data-testid="controls-back-btn"
                  data-menu-default
                  data-menu-back
                  onClick={() => setPauseSubView('main')}
                  className="mt-6 w-full rounded-2xl bg-sky-500 py-3.5 font-display text-base font-bold text-slate-950 hover:bg-sky-400"
                >
                  Back to Pause Menu
                </button>
              </div>
            )}

            {(pauseSubView === 'confirm-exit' || pauseSubView === 'confirm-restart') && (
              <div data-testid={pauseSubView === 'confirm-exit' ? 'exit-confirm-dialog' : 'restart-confirm-dialog'} className="text-center">
                <AlertTriangle className="mx-auto h-12 w-12 text-amber-400" />
                <h2 className="font-display mt-3 text-xl font-bold text-white">
                  {pauseSubView === 'confirm-exit' ? 'Are you sure you want to leave this match?' : 'Restart this match?'}
                </h2>
                <p className="mt-2 text-sm text-slate-300">
                  {pauseSubView === 'confirm-exit' ? 'You will return to the main menu.' : 'Restart this round with the same pilots and reset the scores.'}
                </p>
                <div className="mt-6 grid grid-cols-2 gap-4">
                  <button
                    data-testid={pauseSubView === 'confirm-exit' ? 'confirm-exit-yes' : 'confirm-restart-yes'}
                    onClick={() => pauseSubView === 'confirm-exit'
                      ? engineRef.current?.returnToMenu()
                      : engineRef.current?.restartMatch()}
                    className="rounded-2xl py-4 font-display text-lg font-bold transition bg-amber-500 text-slate-950 hover:bg-amber-400"
                  >
                    YES
                  </button>
                  <button
                    data-testid={pauseSubView === 'confirm-exit' ? 'confirm-exit-no' : 'confirm-restart-no'}
                    data-menu-back
                    data-menu-default
                    onClick={() => setPauseSubView('main')}
                    className="rounded-2xl border py-4 font-display text-lg font-bold transition border-slate-600 bg-slate-800 text-white hover:bg-slate-700"
                  >
                    NO
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Match Results / Winner Announcement */}
      {hud?.mode === 'results' && !contextLost && (
        <div
          data-testid="winner-announcement"
          data-menu-scope="results"
          className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-slate-950/80 p-6"
        >
          <div className="my-auto w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-8 text-center shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300">
              <Trophy className="h-9 w-9" />
            </div>

            <h2 className="font-display mt-4 text-3xl font-extrabold text-white sm:text-4xl">
              {isSinglePlayer
                ? `${hud.p1.name} · Mission complete`
                : hud.winner === 1
                  ? `${hud.p1.name} wins!`
                  : hud.winner === 2
                    ? `${hud.p2.name} wins!`
                    : `${hud.p1.name} and ${hud.p2.name} tie!`}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Orbital Rescue Complete
            </p>

            <div
              className={`mt-6 grid grid-cols-1 gap-4 text-left ${
                isSinglePlayer ? '' : 'sm:grid-cols-2'
              }`}
            >
              <ResultCard
                player={hud.p1}
                isWinner={isSinglePlayer || hud.winner === 1}
                accent="sky"
              />
              {!isSinglePlayer && (
                <ResultCard
                  player={hud.p2}
                  isWinner={hud.winner === 2}
                  accent="amber"
                />
              )}
            </div>

            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                data-menu-default
                data-testid="quick-rematch"
                onClick={beginRound}
                className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-400 px-6 py-3.5 font-display text-base font-bold text-slate-950 hover:bg-emerald-300"
              >
                <RotateCcw className="h-5 w-5" />
                Play Again
              </button>
              <button
                onClick={() => {
                  engineRef.current?.setPilotNames('', '');
                  engineRef.current?.startFlightTest(hud.playerCount);
                }}
                className="flex items-center justify-center gap-2 rounded-2xl bg-sky-500 px-6 py-3.5 font-display text-base font-bold text-slate-950 hover:bg-sky-400"
              >
                <Rocket className="h-5 w-5" />
                Flight Test
              </button>
              <button
                data-menu-back
                onClick={() => engineRef.current?.returnToMenu()}
                className="rounded-2xl border border-slate-600 bg-slate-800 px-6 py-3.5 font-semibold text-white hover:bg-slate-700"
              >
                Main Menu
              </button>
            </div>
            <FestivalResults key={hud.matchId} match={hud.matchId} mode={isSinglePlayer ? 'solo' : 'split'}
              pilots={isSinglePlayer ? [hud.p1] : [hud.p1, hud.p2]} />
          </div>
        </div>
      )}
    </div>
  );
}

function ControllerCard({
  player,
  accentClass,
}: {
  player: PlayerState;
  accentClass: string;
}) {
  return (
    <div className={`rounded-lg border-l-2 ${accentClass} bg-slate-950/60 px-3 py-1.5`}>
      <div className="flex items-center justify-between">
        <span className="font-display text-sm font-bold text-white">
          {player.name} · {player.callsign}
        </span>
        {player.controller.connected ? (
          <Gamepad2 className="h-5 w-5 text-emerald-400" />
        ) : (
          <Keyboard className="h-5 w-5 text-slate-400" />
        )}
      </div>
      <p className="text-sm text-slate-300">{player.controller.label}</p>
    </div>
  );
}

function ControllerGuide() {
  return (
    <div className="controller-guide" aria-label="Controller instructions">
      <div className="controller-guide-title"><Gamepad2 size={19} /> DUALSHOCK 4 CONTROLS</div>
      <div className="controller-guide-actions">
        <span><b className="stick-icon">L</b><small>STEER</small></span>
        <span><b className="button-icon">R2</b><small>BOOST</small></span>
        <span><b className="button-icon">L2</b><small>BRAKE</small></span>
        <span><b className="button-icon">△</b><small>CAMERA</small></span>
        <span><b className="button-icon">OPTIONS</b><small>PAUSE</small></span>
      </div>
    </div>
  );
}

const keyboardControls = {
  1: [
    ['Pitch up / down', 'W / F'], ['Turn left / right', 'A / D'],
    ['Boost / brake', 'Left Shift / S'], ['Roll', 'Q / E'], ['Camera / pause', 'R / Esc'],
  ],
  2: [
    ['Pitch up / down', '↑ / ↓'], ['Turn left / right', '← / →'],
    ['Boost / brake', 'Right Shift / Slash'], ['Roll', 'Comma / Period'], ['Camera / pause', 'M / Esc'],
  ],
} as const;

function ControlsTable({ title, bindings }: {
  title: string;
  bindings: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <section className="rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-sm">
      <h3 className="mb-2 font-semibold text-sky-300">{title}</h3>
      <dl className="space-y-1.5">
        {bindings.map(([action, keys]) => (
          <div key={action} className="grid grid-cols-2 items-center gap-2">
            <dt className="text-slate-200">{action}</dt>
            <dd><kbd className="control-key">{keys}</kbd></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function QuickControls({ player }: { player: PlayerState }) {
  const gamepad = player.controller.connected;
  const bindings = gamepad ? [
    ['Steer', 'Left stick'], ['Boost', 'R2'], ['Brake', 'L2'], ['Camera', 'Triangle'], ['Pause', 'Options'],
  ] : [
    ['Steer', player.id === 1 ? 'W/F · A/D' : 'Arrow keys'],
    ['Boost', player.id === 1 ? 'L Shift' : 'R Shift'],
    ['Brake', player.id === 1 ? 'S' : 'Slash'],
    ['Camera', player.id === 1 ? 'R' : 'M'], ['Pause', 'Esc'],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-slate-900/80 px-2 py-1.5">
      <span className={`font-bold ${player.id === 1 ? 'text-sky-300' : 'text-amber-300'}`}>{player.name}</span>
      {bindings.map(([action, keys]) => (
        <span key={action} className="inline-flex items-center gap-1.5 text-slate-200">
          {action} <kbd className="control-key">{keys}</kbd>
        </span>
      ))}
    </div>
  );
}

// Directions arrive in viewport-normalised coordinates. Project them back
// to pixels before rotating either glyph, especially in a narrow split view.
function bearing(player: PlayerState, split: boolean) {
  const [x, y] = player.nextRingDir;
  const aspect = window.innerWidth / ((split ? 2 : 1) * window.innerHeight);
  return Math.atan2(x * aspect, y) * 180 / Math.PI;
}

function OffscreenWaypoint({ player, learning, split }: { player: PlayerState; learning: boolean; split: boolean }) {
  const [x, y] = player.nextRingDir;
  const offset = Math.max(Math.abs(x), Math.abs(y));
  const directionX = offset < 0.001 ? 1 : x / offset;
  const directionY = offset < 0.001 ? 0 : y / offset;
  const rotation = bearing(player, split);

  return (
    <div className="relative">
      {learning && player.ringsPassed < 1 && player.cameraMode !== 'cockpit' && (
        <div className="pilot-cue absolute left-1/2 top-[75%] w-max max-w-[94%] -translate-x-1/2 rounded-xl bg-slate-950/95 px-3 py-1 text-center text-sm font-bold shadow-lg lg:text-xl">
          {player.nextRingOutside ? 'Follow the arrow' : 'Aim for the diamond'}
          <div style={{ color: player.accentColor }}>
            {player.controller.connected ? 'Move the left stick gently' : player.id === 1 ? 'A ←   D →   W ↑   F ↓' : 'Use the arrow keys'}
          </div>
        </div>
      )}
      {!player.nextRingOutside && (
        <div data-testid={`aim-p${player.id}`} aria-label="Ring centre"
          className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-[3px] bg-slate-950/60 shadow-[0_0_0_3px_#071121]"
          style={{ left: `${50 + x * 50}%`, top: `${50 - y * 50}%`, borderColor: player.accentColor }} />
      )}
      {player.nextRingOutside && (
        <div
          data-testid={`waypoint-p${player.id}`}
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border bg-slate-950/85 p-1.5 shadow-lg"
          style={{ left: `${50 + directionX * 41}%`, top: `${50 - directionY * 18}%`, color: player.accentColor }}
          aria-label={player.nextRingBehind ? 'Checkpoint behind you' : 'Direction to next checkpoint'}
        >
          <ChevronUp strokeWidth={4} className="h-9 w-9 lg:h-12 lg:w-12" style={{ transform: `rotate(${rotation}deg)` }} />
        </div>
      )}
    </div>
  );
}

function PlayerHudPanel({
  player,
  isMission,
  eventText,
  side,
  singlePlayer,
  onToggleCamera,
}: {
  player: PlayerState;
  isMission: boolean;
  eventText: string | null;
  side: 'left' | 'right';
  singlePlayer: boolean;
  onToggleCamera: () => void;
}) {
  const isP1 = player.id === 1;
  const accentText = isP1 ? 'text-sky-400' : 'text-amber-400';
  const borderCol = isP1 ? 'border-sky-500/40' : 'border-amber-500/40';
  const arrowAngle = bearing(player, !singlePlayer) - 45;
  const [targetX, targetY] = player.nextRingDir;
  const guidance = player.nextRingBehind
    ? 'TURN AROUND'
    : Math.abs(targetX) > 0.25 && Math.abs(targetX) >= Math.abs(targetY)
      ? (targetX > 0 ? 'TURN RIGHT' : 'TURN LEFT')
      : Math.abs(targetY) > 0.25
        ? (targetY > 0 ? 'GO UP' : 'GO DOWN')
        : 'STRAIGHT AHEAD';

  return (
    <div
      data-testid={`hud-p${player.id}`}
      className={`flight-panel ${side} ${singlePlayer ? 'solo' : 'split'}`}
    >
      <div className={`instruments ${borderCol}`}>
        <div className="pilot-strip">
          <strong className={accentText}>{player.name}</strong>
          <small>{player.callsign}</small>
          <span className="points">Score <b data-testid={`p${player.id}-score`}>{player.score}</b></span>
          <button data-testid={`p${player.id}-camera-btn`} onClick={onToggleCamera}>
            <Camera size={16} />
            <span data-testid={`p${player.id}-camera-mode`}>{player.cameraMode === 'cockpit' ? 'Cockpit' : '3rd Person'}</span>
          </button>
        </div>
        <div className={`destination ${accentText}`}>
          <Navigation size={19} style={{ transform: `rotate(${arrowAngle}deg)` }} />
          <strong>{isMission ? player.nextRingName : 'ISS'}</strong>
          <span className="font-mono-hud text-white">{player.nextRingDistance} m</span>
          <b>{guidance}</b>
        </div>
        <div className="readouts">
          <span><strong data-testid={`p${player.id}-speed`}>{player.speed}</strong> m/s</span>
          <span>{player.altitude} km</span>
          {isMission && <>
            <span><Flag size={12} /> Rings {player.ringsPassed}</span>
            <span>Targets {player.capsulesCollected}</span>
            <span>Rescues {player.satellitesRescued}</span>
          </>}
          <span title={player.controller.label.toUpperCase()} className={player.controller.connected ? 'text-emerald-300' : 'text-amber-300'}>
            {player.controller.connected ? <Gamepad2 size={17} /> : <Keyboard size={17} />}
            <span className="sr-only" data-testid={`p${player.id}-controller-status`}>{player.controller.label}</span>
          </span>
        </div>
      </div>

      {player.rescuingProgress > 0 && (
        <div className="mt-2 w-52 rounded-lg border border-emerald-400/60 bg-slate-900/95 p-2 text-xs">
          <div className="flex justify-between font-semibold text-emerald-300">
            <span>Rescuing Satellite</span>
            <span className="font-mono-hud">
              {Math.round(player.rescuingProgress * 100)}%
            </span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-400 transition-all"
              style={{ width: `${Math.round(player.rescuingProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {eventText && (
        <div className="flight-event mt-1 rounded-lg border border-slate-700 bg-slate-950/95 px-3 py-1 text-sm font-semibold text-white shadow">
          {eventText}
        </div>
      )}
    </div>
  );
}

function ResultCard({
  player,
  isWinner,
  accent,
}: {
  player: PlayerState;
  isWinner: boolean;
  accent: 'sky' | 'amber';
}) {
  const border = isWinner
    ? 'border-amber-400/70 bg-slate-950/90'
    : 'border-slate-800 bg-slate-950/70';
  const titleColor = accent === 'sky' ? 'text-sky-400' : 'text-amber-400';

  return (
    <div className={`rounded-2xl border ${border} p-4`}>
      <div className="flex items-center justify-between">
        <span className={`font-display text-base font-bold ${titleColor}`}>
          {player.name} · {player.callsign}
        </span>
        {isWinner && (
          <span className="text-xs font-bold text-amber-300">CHAMPION</span>
        )}
      </div>
      <div className="font-mono-hud mt-2 text-3xl font-extrabold text-white">
        {player.score}{' '}
        <span className="text-sm font-normal text-slate-400">pts</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-y-1 text-xs text-slate-300">
        <span>Rings Passed: {player.ringsPassed}</span>
        <span>Targets: {player.capsulesCollected}</span>
        <span>Satellites Rescued: {player.satellitesRescued}</span>
        <span>Shield Bumps: {player.debrisHits}</span>
      </div>
    </div>
  );
}

