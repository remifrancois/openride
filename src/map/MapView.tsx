import { usePreferences, useTranslation } from '@/app/preferences';
import { lazy, Suspense, useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { Box, Maximize, Minimize, LocateFixed, Map as MapIcon, Minus, Mountain, Plus, Scan } from 'lucide-react';
import { routePositionAt, useRideStore } from '@/player/ride-store';
import { useGhostStore } from '@/player/ghost-store';
import { useRaceStore } from '@/multiplayer/race-store';
import { roadById } from '@/roads/library';
import { project, terrainFor, type Terrain } from './terrain';
import { TILE_ATTRIBUTION, visibleTiles } from './street-tiles';

function MapLoadFailed({ fallback }: { fallback: () => void }) {
  useEffect(fallback, [fallback]);
  return <ReliefMap />;
}

const StreetMap = lazy(() => import('./StreetMap').then(m => ({ default: m.StreetMap }))
  .catch(() => ({ default: MapLoadFailed })));
type XY = [number, number];

function lineBounds(line: XY[]) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of line) {
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x, right);
    bottom = Math.max(y, bottom);
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
}

function dot(g: CanvasRenderingContext2D, xy: XY, radius: number, colour: string, border = '#101b19') {
  g.beginPath();
  g.arc(...xy, radius, 0, Math.PI * 2);
  g.fillStyle = colour;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = border;
  g.stroke();
}

function flag(g: CanvasRenderingContext2D, x: number, y: number) {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#101717';
  g.fillRect(-2, -30, 4, 31);
  g.fillRect(-1, -30, 24, 16);
  g.fillStyle = '#fff';
  g.fillRect(-0.7, -29, 1.4, 28);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    if ((i + j) % 2 === 0) g.fillRect(1 + i * 4, -28 + j * 4, 4, 4);
  }
  g.restore();
}

function ReliefMap({ streetError }: { streetError?: () => void }) {
  const t = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const lightMode = usePreferences(s => s.theme === 'light');
  const coords = useRideStore(s => s.routeCoords);
  const course = useRideStore(s => s.course);
  const st = useRideStore(s => s.rideState);
  const length = useRideStore(s => s.totalDistanceM);
  const peers = useRaceStore(s => s.peers);
  const ghost = useGhostStore(s => s.ghostDistanceM);
  const line = useMemo(() => coords.map(p => project(...p)), [coords]);
  const bounds = useMemo(() => lineBounds(line), [line]);
  const [size, setSize] = useState([0, 0]);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<XY>([0, 0]);
  const [follow, setFollow] = useState(true);
  const drag = useRef<XY | null>(null);
  const moving = st.status === 'riding' || st.status === 'paused';
  const reset = () => { setZoom(1); setPan([0, 0]); setFollow(true); };

  useEffect(() => {
    const canvas = ref.current!;
    const size = () => setSize([canvas.clientWidth, canvas.clientHeight]);
    size();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(size);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let current = true;
    setTerrain(null);
    if (!streetError && course?.terrain === 'bundled' && !roadById.has(course.id)) {
      void terrainFor(course.id, lightMode).then(t => { if (current) setTerrain(t); }).catch(() => undefined);
    }
    return () => { current = false; };
  }, [course, lightMode, streetError]);
  useEffect(reset, [moving, course]);

  const [w, h] = size;
  const top = moving ? 24 : Math.min(124, h * 0.32);
  const room = Math.max(50, h - top - Math.min(66, h * 0.2));
  const fit = Math.min(w * 0.74 / Math.max(1e-10, bounds.width), room / Math.max(1e-10, bounds.height));
  const marker = useMemo(() => project(st.position.lon, st.position.lat), [st.position.lon, st.position.lat]);
  const focused = moving && follow;
  const base = fit * zoom * (focused ? Math.min(5, Math.max(1.35, length / 1700)) : 1);
  const scale = streetError && focused ? Math.max(base, zoom * 2 ** 23) : base;
  const left = w / 2 - (focused ? marker[0] : bounds.x) * scale + pan[0];
  const offsetY = (focused ? h / 2 : top + room / 2) - (focused ? marker[1] : bounds.y) * scale + pan[1];
  const tiles = streetError && line.length ? visibleTiles(w, h, scale, left, offsetY) : [];

  useEffect(() => {
    const canvas = ref.current!;
    if (!w || !h || !line.length) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const density = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * density) || canvas.height !== Math.round(h * density)) {
      canvas.width = Math.round(w * density);
      canvas.height = Math.round(h * density);
    }
    g.setTransform(density, 0, 0, density, 0, 0);
    g.clearRect(0, 0, w, h);
    const sx = (x: number) => left + x * scale;
    const sy = (y: number) => offsetY + y * scale;
    const screen = ([x, y]: XY): XY => [sx(x), sy(y)];
    if (terrain) {
      const t = terrain;
      const ratio = scale / t.worldSize;
      const left = sx(t.left / t.worldSize), topY = sy(t.top / t.worldSize);
      g.drawImage(t.image, left, topY, t.image.width * ratio / 2, t.image.height * ratio / 2);
      const used = [screen(line[0]), screen(line[line.length - 1])];
      for (const [x, y, name, major] of t.labels) {
        const a = left + x * ratio, b = topY + y * ratio;
        if (a < 0 || a > w || b < 18 || b > h - 15 || used.some(([i, j]) => Math.abs(i - a) < 110 && Math.abs(j - b) < 46)) continue;
        used.push([a, b]);
        g.textAlign = 'center';
        g.font = (major ? '700 13px' : '600 11px') + ' "Manrope Variable", sans-serif';
        g.strokeStyle = lightMode ? '#ffffffbb' : 'rgba(10,25,24,.75)';
        g.lineWidth = 3;
        g.strokeText(name, a, b);
        g.fillStyle = lightMode ? '#244734' : major ? '#e5ece8' : '#c1d1cb';
        g.fillText(name, a, b);
      }
    }

    g.lineJoin = g.lineCap = 'round';
    const track = new Path2D();
    track.moveTo(...screen(line[0]));
    for (let i = 1; i < line.length; i++) track.lineTo(...screen(line[i]));
    g.shadowColor = '#001609';
    g.shadowBlur = 6;
    g.strokeStyle = '#142321';
    g.lineWidth = 8;
    g.stroke(track);
    g.shadowBlur = 0;
    g.strokeStyle = '#d4fc57';
    g.lineWidth = 4;
    g.stroke(track);
    if (st.distanceM > 0) {
      g.beginPath();
      g.moveTo(...screen(line[0]));
      const last = Math.floor(st.distanceM / length * (line.length - 1));
      for (let i = 1; i <= last; i++) g.lineTo(...screen(line[i]));
      g.lineTo(...screen(marker));
      g.strokeStyle = '#61cfbd';
      g.stroke();
    }
    dot(g, screen(line[0]), 8, '#d4fc57');
    dot(g, screen(line[0]), 3, '#142321');
    flag(g, ...screen(line[line.length - 1]));
    if (moving) {
      for (const peer of peers) {
        const p = routePositionAt(peer.distanceM);
        if (p) dot(g, screen(project(p.lon, p.lat)), 5, '#ffa573');
      }
      const p = ghost != null ? routePositionAt(ghost) : null;
      if (p) dot(g, screen(project(p.lon, p.lat)), 6, '#d6d2fb');
      dot(g, screen(marker), 16, 'rgba(204,255,90,.22)', 'rgba(204,255,90,.35)');
      dot(g, screen(marker), 9, '#d4fc57', '#122020');
      dot(g, screen(marker), 3, '#122020');
    }
    // A real distance scale, also available on offline GPX tracks.
    const metresPerPixel = 40075017 * Math.cos(st.position.lat * Math.PI / 180) / scale;
    const m = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].filter(n => n / metresPerPixel < 90).at(-1) ?? 1;
    g.fillStyle = lightMode ? '#12231a' : '#f2f4ee';
    g.textAlign = 'left';
    g.font = '600 11px "Manrope Variable", sans-serif';
    g.fillText(m >= 1000 ? m / 1000 + ' km' : m + ' m', 20, h - 26);
    g.fillRect(20, h - 20, m / metresPerPixel, 1.5);
  }, [w, h, line, terrain, st, peers, ghost, marker, left, offsetY, scale, length, moving, lightMode]);

  return <>
    {streetError && <div className="street-tiles" aria-hidden="true">
      {tiles.map(tile => <img alt="" key={tile.url} src={tile.url} style={tile.style}
        onError={e => {
          const image = e.currentTarget;
          image.hidden = true;
          if (!image.parentElement?.querySelector('img:not([hidden])')) streetError();
        }} />)}
    </div>}
    <canvas className="relief" ref={ref} aria-label={streetError ? t('Ride map') : t('Course map')} role="img"
      onPointerDown={e => {
        if (moving && follow) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = [e.clientX - pan[0], e.clientY - pan[1]];
      }}
      onPointerMove={e => { if (drag.current) setPan([e.clientX - drag.current[0], e.clientY - drag.current[1]]); }}
      onLostPointerCapture={() => { drag.current = null; }} />
    <div className="map-tools">
      <button onClick={() => setZoom(z => Math.min(12, z * 1.4))} aria-label={t('Zoom in')}><Plus /></button>
      <button onClick={() => setZoom(z => Math.max(0.6, z / 1.4))} aria-label={t('Zoom out')}><Minus /></button>
      <button onClick={() => { reset(); if (moving) setFollow(!follow); }}
        aria-label={moving && follow ? t('Fit course') : t('Recenter map')}>{moving && !follow ? <LocateFixed /> : <Scan />}</button>
    </div>
    <div className="credit">{terrain && <><a href="/terrain/README.md" target="_blank" rel="noreferrer">{t('Mapzen terrain')}</a> · </>}
      {streetError && TILE_ATTRIBUTION ? TILE_ATTRIBUTION : !streetError && course?.source === 'gpx-import' ? t('Local GPX') : <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('© OpenStreetMap contributors')}</a>}</div>
  </>;
}

const Terrain3D = lazy(() => import('./Terrain3D').catch(() => ({ default: MapLoadFailed })));
type Layer = 'local' | 'streets' | 'raster' | 'failed' | '3d' | 'no-terrain';
interface Screen { immersive?: boolean; toggle?: () => void }

function MapLayers({ bundled, initial, immersive, toggle }: Screen & { bundled: boolean; initial: boolean }) {
  const courseId = useRideStore(s => s.course?.id);
  const allowTerrain = bundled || initial;
  const t = useTranslation();
  const [normal, setNormal] = useState<Layer>(() => initial ? onlineLayer() : 'local');
  const [expanded, setExpanded] = useState<Layer>(bundled || initial ? '3d' : 'local');
  const layer = immersive ? expanded : normal;
  const setLayer = immersive ? setExpanded : setNormal;
  const terrainFailed = useCallback(() => setLayer('no-terrain'), [setLayer]);
  const street = layer === 'streets' || layer === 'raster';
  const fallback = useCallback(() => setLayer('raster'), [setLayer]);
  const failed = useCallback(() => setLayer('failed'), [setLayer]);
  useEffect(() => {
    if (!street) return;
    window.addEventListener('offline', failed);
    return () => window.removeEventListener('offline', failed);
  }, [street, failed]);
  return <div className="map-frame">
    {layer === '3d' && courseId
      ? <Suspense fallback={<ReliefMap />}><Terrain3D local={bundled ? courseId : undefined} fallback={terrainFailed} /></Suspense>
      : layer === 'streets'
      ? <Suspense fallback={<ReliefMap />}><StreetMap fallback={fallback} /></Suspense>
      : <ReliefMap streetError={layer === 'raster' ? failed : undefined} />}
    <div className="layers">
      <button aria-pressed={!street && layer !== '3d'} title={bundled ? t('Terrain') : t('Trace')} onClick={() => setLayer('local')}>
        <Mountain /> {bundled ? t('Terrain') : t('Trace')}</button>
      <button aria-pressed={street} onClick={() => { if (!street) setLayer(onlineLayer()); }}
        title={t('Load street tiles from the configured map service')}><MapIcon /> {t('Streets')}</button>
      <button aria-pressed={layer === '3d'} aria-label={t('3D terrain')} disabled={!courseId}
        title={bundled ? t('3D terrain') : t('Load 3D terrain tiles around the rider')} onClick={() => setLayer('3d')}><Box />3D</button>
      {toggle && <button className="fullscreen-btn" aria-label={immersive ? t('Exit fullscreen') : t('Enter fullscreen')}
        title={(immersive ? t('Exit fullscreen') : allowTerrain && !bundled ? t('Fullscreen with online 3D terrain') : t('Enter fullscreen')) + ' (F)'}
        onClick={toggle}>{immersive ? <Minimize /> : <Maximize />}</button>}
    </div>
    {layer === 'no-terrain' && <button className="map-notice" onClick={() => setLayer('3d')}>
      {t('3D terrain unavailable · Retry')}</button>}
    {layer === 'failed' && <button className="map-notice" onClick={() => setLayer(onlineLayer())}>
      {t('Street map unavailable · Retry')}</button>}
  </div>;
}

function onlineLayer(): Layer {
  if (navigator.onLine === false) return 'failed';
  return typeof WebGL2RenderingContext === 'undefined' ? 'raster' : 'streets';
}

export function MapView(screen: Screen) {
  const course = useRideStore(s => s.course);
  const gpxStreets = usePreferences(s => s.gpxStreets);
  const bundled = course?.terrain === 'bundled' && course.source !== 'gpx-import' && !roadById.has(course.id);
  const initial = !!course && !bundled && (course.source !== 'gpx-import' || gpxStreets);
  // A new course gets the correct layer on the first frame. Changes to
  // language, power, and workout settings preserve the rider's choice.
  return <MapLayers {...screen} key={course?.id} bundled={bundled} initial={initial} />;
}
