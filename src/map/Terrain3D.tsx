import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Minus, Plus, RotateCcw } from 'lucide-react';
import { useTranslation } from '@/app/preferences';
import { useRaceStore } from '@/multiplayer/race-store';
import { useGhostStore } from '@/player/ghost-store';
import { routeDistanceAt, routePositionAt, terrainAt, useRideStore } from '@/player/ride-store';
import { localHeights, remoteHeights, tileAt, type HeightGrid } from './heightmap';
import { bearing, createScene, gridPoint, type Camera, type GPS } from './terrain-scene';

const initial = { range: 830, tilt: 41, yaw: 0 };
function locationAt(distance: number): GPS {
  const pos = routePositionAt(Math.max(0, distance))!;
  return [pos.lon, pos.lat];
}

export default function Terrain3D({ local, fallback }: { local?: string; fallback: () => void }) {
  const t = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const coords = useRideStore(s => s.routeCoords);
  const total = useRideStore(s => s.totalDistanceM);
  const distance = useRideStore(s => s.rideState.distanceM);
  const twoWay = useRideStore(s => s.routeLoop && !s.course?.loop && !!s.workoutName);
  const returning = twoWay && distance >= total / 2;
  const peers = useRaceStore(s => s.peers);
  const ghost = useGhostStore(s => s.active ? s.ghostDistanceM : null);
  const [grid, setGrid] = useState<HeightGrid>();
  const [view, setView] = useState(initial);
  const [fixed, lock] = useState<number | null>(null);
  const drag = useRef<{ x: number; y: number; yaw: number; tilt: number }>();
  const [size, resize] = useState(0);
  const centerDistance = fixed ?? distance;
  const [tx, ty] = local ? [0, 0] : tileAt(...locationAt(centerDistance));

  useEffect(() => {
    let current = true;
    const load = local ? localHeights(local) : remoteHeights(tx, ty);
    void load.then(data => { if (current) setGrid(data); }, () => { if (current) fallback(); });
    return () => { current = false; };
  }, [local, tx, ty, fallback]);

  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const scale = Math.min(window.devicePixelRatio || 1, 1500 / w, 960 / h, Math.sqrt(1000000 / (w * h)));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      resize(n => n + 1);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const road = useMemo(() => {
    if (!grid) return;
    // Out-and-back workouts traverse the same line twice. Draw just the current leg
    // so the return gradients cannot cover the outgoing ascent.
    const halfway = Math.floor(coords.length / 2);
    const start = returning ? halfway : 0;
    const end = twoWay && !returning ? halfway + 1 : coords.length;
    return coords.slice(start, end).map((point, i) => {
      const d = routeDistanceAt(start + i);
      return { ...gridPoint(grid, point), grade: terrainAt(d).gradePercent, distance: d };
    });
  }, [grid, coords, twoWay, returning]);
  const draw = useRef<ReturnType<typeof createScene>>();
  useEffect(() => {
    if (!grid || !road || !size) return;
    const frame = requestAnimationFrame(() => {
      try {
        const canvas = ref.current!;
        draw.current ??= createScene(canvas);
        const rider = locationAt(distance);
        const heading = bearing(locationAt(distance - 10), locationAt(Math.min(total, distance + 10)));
        const forward = bearing(locationAt(centerDistance - 30), locationAt(Math.min(total, centerDistance + 105)));
        const camera: Camera = { ...view, center: locationAt(centerDistance), yaw: view.yaw + forward };
        const others = peers.map(peer => locationAt(peer.distanceM));
        if (ghost != null) others.push(locationAt(ghost));
        draw.current(grid, camera, road, rider, heading, distance, others);
        canvas.dataset.ready = 'true';
      } catch { fallback(); }
    });
    return () => cancelAnimationFrame(frame);
  }, [size, view, grid, road, peers, ghost, total, distance, centerDistance, fallback]);

  function zoom(factor: number) {
    setView(v => ({ ...v, range: Math.min(2200, Math.max(220, v.range * factor)) }));
  }
  function reset() { lock(null); setView(initial); }
  return <>
    <canvas className="relief terrain-scene" ref={ref} role="img" aria-label={t('3D terrain map')}
      title={t('Drag to rotate and tilt the camera')} onWheel={e => zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12)}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, yaw: view.yaw, tilt: view.tilt };
      }}
      onPointerMove={e => {
        const start = drag.current;
        if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const yaw = start.yaw - (e.clientX - start.x) * .007;
        const tilt = Math.min(78, Math.max(28, start.tilt + (e.clientY - start.y) * .17));
        setView(v => ({ ...v, yaw, tilt }));
      }}
      onLostPointerCapture={() => { drag.current = undefined; }} onDoubleClick={reset} />
    {!grid && <div role="status" className="map-notice">{t('Loading 3D terrain…')}</div>}
    <div className="map-tools camera-tools">
      <button aria-pressed={fixed == null} aria-label={t('Follow rider')} title={t('Follow rider')}
        onClick={() => lock(fixed == null ? distance : null)}><LocateFixed /></button>
      <button aria-label={t('Zoom in')} disabled={view.range <= 220} onClick={() => zoom(.8)}><Plus /></button>
      <button aria-label={t('Zoom out')} disabled={view.range >= 2200} onClick={() => zoom(1.25)}><Minus /></button>
      <button aria-label={t('Reset camera')} title={t('Reset camera')} onClick={reset}><RotateCcw /></button>
    </div>
    <div className="credit"><a href="/terrain/README.md" target="_blank" rel="noreferrer">{t('Mapzen terrain')}</a>
      {' · '}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('© OpenStreetMap contributors')}</a></div>
  </>;
}
