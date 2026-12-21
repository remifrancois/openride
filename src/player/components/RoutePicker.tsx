import { Link } from 'react-router-dom';
import { FamousRoads } from '@/roads/FamousRoads';
import { roadById, countries } from '@/roads/library';
import { routeTitle } from '@/app/display-names';
import { usePreferences, useTranslation, decimal, locale } from '@/app/preferences';
import { useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, Check, ChevronDown, FileUp, MapPin, Mountain, Plus, Route, Trash2 } from 'lucide-react';
import { useRideStore } from '../ride-store';
import { DEMO_ROUTES, savedCourse, type RouteDescriptor } from '../demo-routes';
import { routeFromTrack } from '@/elevation/elevation';
import { elevationGainLoss } from '@/models/activity-stats';
import { project } from '@/map/terrain';
import { importGpx } from '@/routing/gpx';
import { PlaceSearch } from './PlaceSearch';
import type { GeocodeResult } from '@/routing/geocode';

function preview(desc: RouteDescriptor) {
  const road = routeFromTrack(desc.points, desc.elevations, desc.loop);
  const ascent = elevationGainLoss(road.vertices.map(v => v.elevationM)).gain;
  const points = desc.points.map(p => project(p.lon, p.lat));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const scale = Math.min(60 / (r - l), 54 / (b - t));
  const line = points.map(([x, y]) =>
    (36 + (x - (l + r) / 2) * scale).toFixed(1) + ',' + (32 + (y - (t + b) / 2) * scale).toFixed(1)).join(' ');
  return { distance: road.totalDistanceM / 1000, ascent, line };
}

export function CourseButton({ desc, pick, active }: {
  desc: RouteDescriptor; pick: (route: RouteDescriptor) => void; active?: boolean;
}) {
  const t = useTranslation();
  const current = useRideStore(s => s.routeId === desc.id);
  const selected = active ?? current;
  const info = useMemo(() => preview(desc), [desc]);
  return <button className="course-option" aria-pressed={selected} onClick={() => pick(desc)}>
    <span className="route-shape"><svg viewBox="0 0 72 64" aria-hidden="true">
      <polyline points={info.line} fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" strokeWidth="2.7" />
    </svg></span>
    <span className="option-copy"><strong>{routeTitle(t, desc.id, desc.name)}</strong><small>{t(desc.location)}</small>
      <span className="option-meta"><Route />{decimal(info.distance)} km <Mountain />{info.ascent.toLocaleString(locale())} m</span></span>
    {selected && <span className="checked"><Check size={14} strokeWidth={3} /></span>}
  </button>;
}

export function RoutePicker({ add, close }: { add: () => void; close?: () => void }) {
  const t = useTranslation();
  const library = useRideStore(s => s.library);
  const current = useRideStore(s => s.course);
  const [section, show] = useState<'famous' | 'saved' | 'ride' | 'plan'>(() =>
    current?.source === 'demo' && current.id !== 'alpe' && !roadById.has(current.id) ? 'ride' : 'famous');
  const saved = section === 'saved';
  const custom = current && current.source !== 'demo' && !library.some(e => e.id === current.id);
  const courses = useMemo(() => library.map(savedCourse), [library]);
  function pick(desc: RouteDescriptor) {
    void useRideStore.getState().loadRoute(desc);
    close?.();
  }
  return <div className="route-picker">
    <div className="picker-heading"><h2>{t('Routes')}</h2><button className="minor" onClick={add}><Plus /> {t('Add route')}</button></div>
    <div className="tabs road-tabs">
      <button aria-pressed={section === 'famous'} onClick={() => show('famous')}>{t('Famous roads')}</button>
      <button aria-pressed={saved} onClick={() => show('saved')}>{t('My routes')} {library.length > 0 && <span>{library.length}</span>}</button>
      <button aria-pressed={section === 'ride'} onClick={() => show('ride')}>{t('Just ride')}</button>
      <button aria-pressed={section === 'plan'} onClick={() => show('plan')}>{t('Plan A → B')}</button>
    </div>
    {section === 'famous' ? <FamousRoads close={close} /> : section === 'plan'
      ? <div className="course-list"><AddRoute planningOnly close={() => { show('saved'); close?.(); }} /></div>
      : <div className="course-list">
      {!saved && <p className="muted">{t('Choose a local road with terrain. Loop courses repeat until you finish.')}</p>}
      {saved && !library.length && <div className="blank"><Bookmark /><p>{t('Bookmark a course, import GPX or plan a new route to keep it here.')}</p></div>}
      {!saved && custom && <CourseButton desc={current} pick={pick} />}
      {(saved ? courses : DEMO_ROUTES).map(desc =>
        <div className="course-row" key={desc.id}>
          <CourseButton desc={desc} pick={pick} />
          {saved && <button className="icon-btn delete-course" aria-label={t('Remove ') + routeTitle(t, desc.id, desc.name)} onClick={() => {
            if (window.confirm(t('Remove this route from your library? Your rides will stay in Activities.'))) {
              useRideStore.getState().deleteCourse(desc.id);
            }
          }}><Trash2 /></button>}
        </div>)}
    </div>}
    {section !== 'plan' && <button className="import-link" onClick={add}><FileUp /> {t('Import GPX or plan a route')} <ArrowUpRight /></button>}
  </div>;
}

export function AddRoute({ close, planningOnly = false }: { close: () => void; planningOnly?: boolean }) {
  const t = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState<GeocodeResult | null>(null);
  const [end, setEnd] = useState<GeocodeResult | null>(null);
  const [err, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { gpxStreets, setGpxStreets } = usePreferences();
  const elevation = useRideStore(s => s.useElevationNetwork);
  const actions = useRideStore.getState;
  const attempted = useRef(false);

  async function load(file?: File) {
    if (busy) return;
    setBusy(true);
    attempted.current = true;
    setError('');
    try {
      if (file) await actions().loadRoute(await importGpx(file));
      else if (start && end) {
        await actions().planDestinationRide(start, end, {
          name: start.shortName + ' → ' + end.shortName, location: 'Planned route',
        });
      } else return;
      const s = actions();
      if (s.planError || s.routeError) throw new Error(s.planError ?? s.routeError!);
      s.saveCourse();
      close();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open this route.');
    } finally { setBusy(false); }
  }
  return <div className="stack">
    {!planningOnly && <><input ref={ref} type="file" accept=".gpx,application/gpx+xml" hidden aria-label={t('GPX file')}
      onChange={e => { const file = e.target.files?.[0]; if (file) void load(file); e.target.value = ''; }} />
    <button className="outline drop-file" disabled={busy} onClick={() => ref.current?.click()}><FileUp /> {t('Choose a GPX file')}</button>
    <p className="muted">{t('Import a continuous track with elevation. Files stay on this device. Tracks without height readings ride flat.')}</p>
    <label className="toggle"><input type="checkbox" checked={gpxStreets}
      onChange={e => setGpxStreets(e.target.checked)} />{t('Show a street map for GPX routes')}</label>
    <p className="muted">{t('The map service receives tile requests for the area on screen. Turn this off to use only the local trace.')}</p>
    </>}
    <Link className="outline" to="/itinerary"><Route />{t('Build a route')}<ArrowUpRight /></Link>
    <h3 className="section-rule">{t('Plan online')}</h3>
    <PlaceSearch label={t('Start')} placeholder={t('Town or latitude, longitude')} value={start} onPick={setStart} onClear={() => setStart(null)} />
    <PlaceSearch label={t('Destination')} placeholder={t('Town or latitude, longitude')} value={end} onPick={setEnd} onClear={() => setEnd(null)} />
    <label className="toggle"><input type="checkbox" checked={elevation} onChange={e => actions().setUseElevationNetwork(e.target.checked)} />
      {t('Include online elevation')}</label>
    <p className="muted">{t('Place searches and directions use Nominatim and OSRM with')} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('© OpenStreetMap contributors')}</a>. {elevation
      ? <>{t('The terrain service receives sampled coordinates.')} {import.meta.env.VITE_ELEVATION_URL ? t('Using your configured provider.') : <a href="https://open-meteo.com/en/docs/elevation-api" target="_blank" rel="noreferrer">Open-Meteo · Copernicus DEM</a>}</>
      : t('New online routes will ride flat.')}</p>
    {attempted.current && err && <div role="alert" className="warning">{t(err)}</div>}
    <button className="primary" disabled={!start || !end || busy} onClick={() => void load()}><MapPin />{busy ? t('Preparing course…') : t('Plan and save route')}</button>
  </div>;
}

export function RouteInfo({ open }: { open: () => void }) {
  const t = useTranslation();
  const course = useRideStore(s => s.course);
  const saved = useRideStore(s => s.library.some(e => e.id === s.routeId));
  const total = useRideStore(s => s.totalDistanceM);
  const ascent = useRideStore(s => s.elevationGainM);
  const profile = useRideStore(s => s.routeProfile);
  const loop = useRideStore(s => s.routeLoop);
  if (!course) return null;
  const title = routeTitle(t, course.id, course.name);
  const road = roadById.get(course.id);
  const delta = profile.at(-1)![1] - profile[0][1];
  return <div className="course-title">
    <div className="kicker"><MapPin />{road ? t(road.region) + ', ' + t(countries[road.country]) : t(course.location)} <i /> {loop ? (course.loop ? t('Loop') : t('Out and back')) : course.type ? t(course.type) : (course.terrain === 'flat' ? t('Flat') : t('Point to point'))}</div>
    <div className="course-name"><button onClick={open} aria-label={t('Choose route, current ') + title}>
      <span>{title}</span><ChevronDown /></button>
      <button className="save-course" aria-pressed={saved} aria-label={saved ? t('Remove bookmark') : t('Bookmark route')} onClick={() => {
        const s = useRideStore.getState();
        if (!saved) s.saveCourse();
        else if (course.source === 'demo' || window.confirm(t('Remove this route from your library?'))) s.deleteCourse(course.id);
      }}><Bookmark fill={saved ? 'currentColor' : 'none'} /></button>
    </div>
    <div className="course-stats">
      <span><Route />{decimal(total / 1000, 2)} km</span>
      <span><Mountain />{ascent.toLocaleString(locale())} m</span>
      {!loop && <span>{decimal(100 * delta / total)}{t('% avg')}</span>}
    </div>
  </div>;
}
