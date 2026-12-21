import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Ban, Bike, Bookmark, Check, CirclePlus, Download, MapPin, Plus, Redo2, Repeat, Scan, Search, Trash2, Undo2, X, type LucideIcon } from 'lucide-react';
import { lengthLabel } from '@/app/format';
import { useTranslation } from '@/app/preferences';
import type { Itinerary, StoredRoute } from '@/models/types';
import { PlaceSearch } from '@/player/components/PlaceSearch';
import { useRideStore } from '@/player/ride-store';
import type { GeoPoint } from '@/ride-engine/types';
import { useRiderStore } from '@/rider/rider-store';
import { PlannerMap } from './PlannerMap';
import { RouteProfile } from './RouteProfile';
import { asCourse, downloadCourse, emptyPlan, insertAt, MAX_AVOID, MAX_STOPS, places, type PlaceType, type Poi, type Stop } from './routing';
import { useDirections, usePlaces } from './useDirections';
import './itinerary.css';

function Tool({ label, icon: Icon, action, pressed, disabled }: {
  label: string; icon: LucideIcon; action: () => void; pressed?: boolean; disabled?: boolean;
}) {
  return <button className="icon-btn" type="button" aria-pressed={pressed} aria-label={label} title={label}
    disabled={disabled} onClick={action}><Icon /></button>;
}

const coordinates = (p: GeoPoint) => p.lat.toFixed(5) + ', ' + p.lon.toFixed(5);

function Editor() {
  const t = useTranslation();
  const navigate = useNavigate();
  const [name, rename] = useState('');
  const [past, setPast] = useState<Itinerary[]>([]);
  const [future, setFuture] = useState<Itinerary[]>([]);
  const [plan, setPlan] = useState(emptyPlan);
  const [saved, setSaved] = useState<StoredRoute>();
  const [view, focus] = useState<GeoPoint[]>();
  const [cursor, inspect] = useState<number>();
  const [avoid, setAvoid] = useState(false);
  const [message, notify] = useState('');
  const [searchKey, resetSearch] = useState(0);
  const library = useRideStore(s => s.library);
  const busy = useRideStore(s => s.saving || s.loadingRoute || s.planning || s.rideState.status !== 'idle' || !!s.lastActivity);
  const editable = library.filter(r => r.itinerary);
  const routes = useDirections(plan, saved);
  const path = routes.active;
  const nearby = usePlaces(path);
  const direct = plan.profile === 'direct';
  const avoiding = !direct && avoid;
  const title = name.trim() || t('My route');
  const stops = plan.stops;
  const stored = path && library.find(r => r.id === path.id);
  const upToDate = stored && stored.name === title && JSON.stringify(stored.itinerary) === JSON.stringify(plan);
  function show(next: Itinerary) {
    setPlan(next);
    setAvoid(false);
    notify('');
    inspect(undefined);
  }
  function change(patch: Partial<Itinerary>) {
    setPast([...past.slice(-39), plan]);
    setFuture([]);
    show({ ...plan, ...patch });
  }
  function open(route?: StoredRoute) {
    if ((stops.length || plan.avoid.length) && !upToDate && !window.confirm(t('Discard unsaved changes to this route?'))) return;
    setPast([]); setFuture([]);
    setSaved(route);
    rename(route?.name ?? '');
    show(route?.itinerary ?? emptyPlan());
    focus(route?.points);
    resetSearch(n => n + 1);
  }
  function add(stop: Stop, insert = false) {
    if (stops.length >= MAX_STOPS) { notify('Waypoint limit reached.'); return; }
    const next = [...stops];
    next.splice(insert ? insertAt(plan, path, stop) : stops.length, 0, stop);
    change({ stops: next });
  }
  function place(p: GeoPoint, insert: boolean) {
    if (avoiding) change({ avoid: [...plan.avoid, { ...p, radius: 200 }] });
    else add(p, insert);
  }
  function move(i: number, p: GeoPoint, area: boolean) {
    if (area) change({ avoid: plan.avoid.map((a, j) => i === j ? { ...a, ...p } : a) });
    else change({ stops: stops.map((s, j) => i === j ? p : s) });
  }
  function swap(i: number, j: number) {
    const next = [...stops];
    [next[i], next[j]] = [next[j], next[i]];
    change({ stops: next });
  }
  function addPlace(p: Poi) {
    add({ lat: p.lat, lon: p.lon, name: p.name ?? t(places[p.type]) }, true);
  }
  async function save(ride: boolean) {
    if (!path || busy) return;
    const state = useRideStore.getState;
    await state().loadRoute(asCourse(path, plan, title));
    if (state().routeId === path.id && !state().routeError) {
      if (!upToDate) state().saveCourse();
      if (!state().routeError) {
        notify('');
        if (ride) navigate('/');
        return;
      }
    }
    notify(state().routeError ?? 'Could not save this route.');
  }
  const status = routes.pending ? 'Calculating route…' : routes.issue ?? routes.error;
  const toolHint = avoiding ? 'Click the centre of an area to avoid.' : !stops.length
    ? 'Click the map to add your start.' : stops.length === 1 ? 'Click the map to add a destination.'
      : 'Drag a pin to move it. Click the line to insert a waypoint.';

  return <div className="planner">
    <aside className="plan-panel" aria-label={t('Route options')}>
      <div className="plan-group">
        <div className="split">
          <h1 className="page-title">{t('Build a route')}</h1>
          <Tool icon={Plus} label={t('New route')} action={() => open()} />
        </div>
        {editable.length > 0 && <label className="field">{t('Open a saved route')}
          <select value="" onChange={e => open(editable.find(r => r.id === e.target.value))}>
            <option value="" disabled>{t('Select a route…')}</option>
            {editable.map(r => <option key={r.id} value={r.id}>{r.name} · {lengthLabel(r.distanceM)}</option>)}
          </select>
        </label>}
        <label className="field">{t('Route name')}<input maxLength={100} value={name} placeholder={t('My route')}
          onChange={e => rename(e.target.value)} /></label>
        <div className="tabs">
          <button aria-pressed={!direct} onClick={() => direct && change({ profile: 'fastbike' })}>{t('Follow roads')}</button>
          <button aria-pressed={direct} onClick={() => !direct && change({ profile: 'direct' })}>{t('Direct lines')}</button>
        </div>
        {!direct && <label className="field">{t('Routing preference')}
          <select value={plan.profile} onChange={e => change({ profile: e.target.value as Itinerary['profile'] })}>
            <option value="fastbike">{t('Road cycling')}</option><option value="trekking">{t('Touring')}</option>
          </select>
        </label>}
        <p className="muted">{direct ? t('Direct lines skip routing and elevation. Map tiles still load online.')
          : t('BRouter receives waypoints and areas to avoid when you edit this route.')}</p>
      </div>
      <div className="plan-group">
        <div className="split"><h3><MapPin />{t('Waypoints')}</h3><small>{stops.length} / {MAX_STOPS}</small></div>
        <PlaceSearch key={searchKey} label={t('Find a place to add')} placeholder={t('Town or latitude, longitude')}
          value={null} onClear={() => resetSearch(n => n + 1)} onPick={r => {
            const stop = { lon: r.lon, lat: r.lat, name: r.shortName };
            add(stop); focus([stop]); resetSearch(n => n + 1);
          }} />
        <ol className="plan-list" aria-label={t('Waypoints')}>
          {stops.map((s, i) => <li key={i}>
            <button className="plan-focus" onClick={() => focus([s])} title={coordinates(s)}>
              <b>{i + 1}</b><span>{s.name || coordinates(s)}</span>
            </button>
            <Tool icon={ArrowUp} label={t('Move waypoint {n} up', { n: i + 1 })} disabled={i === 0} action={() => swap(i, i - 1)} />
            <Tool icon={ArrowDown} label={t('Move waypoint {n} down', { n: i + 1 })} disabled={i === stops.length - 1} action={() => swap(i, i + 1)} />
            <Tool icon={X} label={t('Remove waypoint {n}', { n: i + 1 })} action={() => change({ stops: stops.filter((_, j) => j !== i) })} />
          </li>)}
        </ol>
        <label className="toggle"><input type="checkbox" checked={plan.loop} onChange={e => change({ loop: e.target.checked })} />
          {t('Return to start')}</label>
        {!direct && <>
          <button className="minor" aria-pressed={avoiding} disabled={plan.avoid.length >= MAX_AVOID}
            onClick={() => setAvoid(!avoid)}><Ban />{avoiding ? t('Cancel') : t('Avoid an area')}</button>
          {plan.avoid.map((a, i) => <div key={i} className="plan-zone">
            <button onClick={() => focus([a])}>{t('Avoidance area {n}', { n: i + 1 })}</button>
            <label className="field"><select value={a.radius} aria-label={t('Radius of area {n}', { n: i + 1 })}
              onChange={e => change({ avoid: plan.avoid.map((p, j) => i === j ? { ...p, radius: Number(e.target.value) } : p) })}>
              {[50, 100, 200, 500, 1000, 2000, 5000].map(r => <option key={r} value={r}>{lengthLabel(r)}</option>)}
            </select></label>
            <Tool icon={X} label={t('Remove area {n}', { n: i + 1 })} action={() => change({ avoid: plan.avoid.filter((_, j) => j !== i) })} />
          </div>)}
        </>}
      </div>
      {!direct && path && <div className="plan-group">
        <h3>{t('Route choices')}</h3>
        {routes.paths.map((r, i) => <button key={r.id} aria-pressed={path === r} className="option" onClick={() => { routes.select(r); inspect(undefined); }}>
          {t('Route {n}', { n: i + 1 })} · {lengthLabel(r.length)} {r.elevations && ' · ↗ ' + Math.round(r.gain) + ' m'}
          {r === path && <Check />}
        </button>)}
        {!routes.compared && <button className="minor" disabled={routes.comparing} onClick={() => void routes.compare()}>
          {routes.comparing ? t('Calculating route…') : t('Compare alternatives')}</button>}
      </div>}
      <div className="plan-group">
        <h3>{t('Points of interest')}</h3>
        <div className="plan-zone">
          <label className="field"><select aria-label={t('Points of interest')} value={nearby.type}
            onChange={e => nearby.select(e.target.value as PlaceType)}>
            {Object.entries(places).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select></label>
          <button className="minor" disabled={!path || nearby.busy} onClick={() => void nearby.search()}><Search />{nearby.busy ? '…' : t('Find nearby')}</button>
        </div>
        <small>{t('Search sends up to the first 30 km of the route to Overpass.')}</small>
        {nearby.status && <p className="muted" role="status">{t(nearby.status)}</p>}
        {nearby.items.map((p, i) => <div className="plan-zone" key={p.id}>
          <button className="plan-focus" onClick={() => focus([p])}><MapPin /><span>{p.name || t(places[p.type]) + ' ' + (i + 1)}</span></button>
          <Tool icon={CirclePlus} label={t('Add {place} as a waypoint', { place: p.name ?? t(places[p.type]) })} action={() => addPlace(p)} />
        </div>)}
        <small>{t('Saved in this browser')} · {t('Place names are searched with Nominatim.')}</small>
      </div>
    </aside>
    <div className="plan-preview">
      <div className="plan-map">
        <PlannerMap plan={plan} path={path} alternatives={routes.paths} pois={nearby.items} view={view}
          hover={cursor != null ? path?.profile[cursor]?.point : undefined} avoiding={avoiding}
          onSelect={r => { routes.select(r); inspect(undefined); }} onPlace={place} onMove={move} onPoi={addPlace} />
        <div className="plan-hint" aria-live="polite">{t(toolHint)}</div>
        <div className="plan-tools" role="group" aria-label={t('Edit route')}>
          <Tool icon={Repeat} label={t('Close loop')} pressed={plan.loop} disabled={stops.length < 2}
            action={() => change({ loop: !plan.loop })} />
          <Tool icon={ArrowUpDown} label={t('Reverse route')} disabled={stops.length < 2}
            action={() => change({ stops: [...stops].reverse() })} />
          <Tool icon={Undo2} label={t('Undo')} disabled={!past.length}
            action={() => { setFuture([...future, plan]); show(past[past.length - 1]); setPast(past.slice(0, -1)); }} />
          <Tool icon={Redo2} label={t('Redo')} disabled={!future.length}
            action={() => { setPast([...past, plan]); show(future[future.length - 1]); setFuture(future.slice(0, -1)); }} />
          <Tool icon={Trash2} label={t('Clear map')} disabled={!stops.length && !plan.avoid.length}
            action={() => change({ stops: [], avoid: [], loop: false })} />
          <Tool icon={Scan} label={t('Fit course')} disabled={!stops.length}
            action={() => focus([...(path?.points ?? []), ...stops])} />
        </div>
      </div>
      <RouteProfile path={path} cursor={cursor} inspect={inspect} />
    </div>
    <footer className="plan-actions">
      <div role="status">{message ? <span className="warning">{t(message)}</span> : busy ? t('Finish the current ride before loading a route.')
        : status ? <>{t(status)} {routes.error && !path && <button className="lime" onClick={routes.retry}>{t('Retry')}</button>}</>
        : upToDate ? <span className="lime">{t('Saved in this browser')}</span> : saved && t('A changed route is saved as a new course.')}</div>
      <div>
        <Tool icon={Download} label={t('Download GPX')} disabled={!path} action={() => path && downloadCourse(path, title)} />
        <button className="outline" onClick={() => void save(false)} disabled={busy || !path || !!upToDate}><Bookmark />{t('Save route')}</button>
        <button className="primary" onClick={() => void save(true)} disabled={busy || !path}><Bike />{t('Save & ride')}</button>
      </div>
    </footer>
  </div>;
}

export default function ItineraryView() {
  const rider = useRiderStore(s => s.user.id);
  return <Editor key={rider} />;
}
