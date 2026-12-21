import { useCallback, useEffect, useRef, useState } from 'react';

export function useRideFullscreen() {
  const root = useRef<HTMLDivElement>(null);
  const [immersive, set] = useState(false);
  const toggle = useCallback(() => {
    if (immersive) {
      set(false);
      if (document.fullscreenElement === root.current) void document.exitFullscreen().catch(() => {});
    } else {
      set(true);
      // The fixed layout also works in embedded views and browsers without native fullscreen.
      void root.current?.requestFullscreen?.().catch(() => {});
    }
  }, [immersive]);
  useEffect(() => {
    function changed() { set(document.fullscreenElement === root.current); }
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]'))) return;
      if (e.key.toLowerCase() === 'f' || (immersive && e.key === 'Escape')) {
        e.preventDefault();
        toggle();
      }
    }
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      window.removeEventListener('keydown', key);
    };
  }, [toggle, immersive]);
  return { root, immersive, toggle };
}
