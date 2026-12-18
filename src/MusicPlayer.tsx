import { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Minus, X } from 'lucide-react';

export function MusicPlayer({ id, title, stop }: { id: string; title: string; stop: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{x:number; y:number} | null>(null);
  const [small, minimize] = useState(false);

  function move(x: number, y: number) {
    const el = panel.current!;
    el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, x)) + 'px';
    el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, y)) + 'px';
    el.style.bottom = el.style.right = 'auto';
  }

  useEffect(() => {
    const fit = () => {
      const el = panel.current!;
      if (el.style.left) move(el.offsetLeft, el.offsetTop);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(panel.current!);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  return <aside ref={panel} aria-label="Now playing" className="music-panel" data-small={small}>
    <div className="flex items-center gap-2">
      <span className="cursor-move touch-none p-2" aria-label="Drag player"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {x:e.clientX - panel.current!.offsetLeft, y:e.clientY - panel.current!.offsetTop};
        }}
        onPointerMove={e => {
          if (drag.current) move(e.clientX - drag.current.x, e.clientY - drag.current.y);
        }}
        onLostPointerCapture={() => { drag.current = null; }}><GripHorizontal size={18}/></span>
      <button className="flex-1 truncate text-left" title={title} aria-expanded={!small}
        onClick={() => minimize(!small)}>{title}</button>
      {!small && <>
        <button aria-label="Minimise player" onClick={() => minimize(true)}><Minus size={18}/></button>
        <button aria-label="Stop music" onClick={stop}><X size={18}/></button>
      </>}
    </div>
    <iframe title="YouTube song player" tabIndex={small ? -1 : 0} aria-hidden={small}
      src={'https://www.youtube-nocookie.com/embed/' + id + '?playsinline=1&autoplay=1'}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" />
  </aside>;
}
