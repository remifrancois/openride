import { segmentTitle, routeTitle, riderName } from '@/app/display-names';
import { useTranslation, decimal } from '@/app/preferences';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Bike, Bookmark, Flag, Globe2, Search, Trophy, X } from 'lucide-react';
import { dateLabel, duration, lengthLabel } from '@/app/format';
import { listSegments, listEfforts, leaderboard } from './segment-store';
import type { SegmentDef } from './models';
import { useRiderStore } from '@/rider/rider-store';
import { useRideStore } from '@/player/ride-store';
import { CourseButton } from '@/player/components/RoutePicker';
import { countryOf, matchesSearch, profileFor, regions, suggestedSegments, type Region } from './directory';
import { roadById } from '@/roads/library';
import { DEMO_ROUTES, savedCourse } from '@/player/demo-routes';

function SegmentCard({ segment, demo }: { segment: SegmentDef; demo: boolean }) {
  const t = useTranslation();
  const user = useRiderStore(s => s.user.id);
  const riders = useRiderStore(s => s.riders);
  const rows = useMemo(() => leaderboard(segment.id, demo), [segment, demo]);
  const history = useMemo(() => listEfforts(segment.id)
    .filter(e => e.userId === user && Boolean(e.simulated) === demo)
    .sort((a, b) => b.date.localeCompare(a.date) || (a.lap ?? 1) - (b.lap ?? 1)), [segment, demo, user]);
  return <section className="board-card">
    <div className="split">
      <h3><Flag className="lime" /> {segmentTitle(t, segment)}</h3>
      <strong>{lengthLabel(segment.distanceM)}</strong>
    </div>
    <p className="muted mt-1 mb-4">{t(segment.category ?? '')} · {lengthLabel(segment.startM)} – {lengthLabel(segment.endM)}</p>
    {!rows.length && <p className="muted">{demo ? t('No demo times yet') : t('No sensor times yet')}</p>}
    {rows.map(({ rank, effort, isKom }) => <div key={effort.id} className="split">
      <strong className="inline-controls">{isKom ? <Trophy className="lime" /> : rank} <span>{riderName(t, riders.find(r => r.id === effort.userId)?.name ?? effort.userName)}</span></strong>
      <span>{effort.avgPowerW} W · <b>{duration(effort.timeMs, true)}</b></span>
    </div>)}
    {history.length > 0 && <details>
      <summary>{t('My efforts (')}{history.length})</summary>
      {history.map(e => <Link className="split" key={e.id} to={'/activities/' + e.activityId}>
        <span>{dateLabel(e.date)} {t('· Lap')} {e.lap ?? 1}</span>
        <span>{decimal(e.avgSpeedKmh)} km/h · {duration(e.timeMs, true)} ↗</span>
      </Link>)}
    </details>}
  </section>;
}

function Suggestion({ segment, pick }: { segment: SegmentDef; pick: () => void }) {
  const t = useTranslation();
  const course = DEMO_ROUTES.find(r => r.id === segment.routeId)!;
  const { path, ascent, grade } = useMemo(() => profileFor(segment, course), [segment, course]);
  const category = segment.category ?? 'rolling';
  return <button className="segment-pick" data-category={category} onClick={pick}>
    <span className="split"><span className="pick-type">{t(category)}</span><ArrowUpRight /></span>
    <strong>{segmentTitle(t, segment)}</strong>
    <small>{routeTitle(t, course.id, course.name)}</small>
    <svg viewBox="0 0 300 60" aria-hidden="true" preserveAspectRatio="none">
      <path d={path + 'V60H0Z'} fill="currentColor" opacity=".14" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
    <span className="pick-stats">
      <span>{lengthLabel(segment.distanceM)}</span><span>↗ {ascent} m</span><span>{decimal(grade)}{t('% avg')}</span>
    </span>
  </button>;
}

const categories = ['all', 'climb', 'sprint', 'rolling'] as const;

export function SegmentsView() {
  const riderId = useRiderStore(s => s.user.id);
  return <Directory key={riderId} />;
}

function Directory() {
  const t = useTranslation();
  const [demo, select] = useState(useRideStore.getState().useMock);
  const [query, search] = useState('');
  const [region, choose] = useState<Region>('all');
  const [road, focusRoad] = useState('');
  const [selected, focusSegment] = useState('');
  const [category, filter] = useState<typeof categories[number]>('all');
  const idle = useRideStore(s => s.rideState.status === 'idle');
  const library = useRideStore(s => s.library);
  const routes = useMemo(() => [...DEMO_ROUTES,
    ...library.filter(saved => !DEMO_ROUTES.some(r => r.id === saved.id)).map(savedCourse)], [library]);
  const savedId = useRideStore(s => s.lastSavedActivityId);
  const [segments] = useState(listSegments);
  const content = useRef<HTMLDivElement>(null);

  function reset(next: Region = 'all', route = '') {
    choose(next);
    focusRoad(route);
    search('');
    filter('all');
    focusSegment('');
    if (content.current) content.current.scrollTop = 0;
  }
  const inRegion = (id: string) => region === 'all' || countryOf(id) === region;
  const allRoads = routes.filter(r => inRegion(r.id));
  const filtered = segments.filter(segment => {
    const route = routes.find(r => r.id === segment.routeId);
    return inRegion(segment.routeId) && matchesSearch(t, segment, route, query) &&
      (category === 'all' || segment.category === category);
  });
  const visible = filtered.filter(s => (!road || s.routeId === road) && (!selected || selected === s.id));
  const roads = allRoads.filter(r => filtered.some(s => s.routeId === r.id));
  const groups = new Map<string, SegmentDef[]>();
  for (const seg of visible) {
    const list = groups.get(seg.routeId) ?? [];
    list.push(seg);
    groups.set(seg.routeId, list);
  }
  const suggestions = !selected ? suggestedSegments(visible) : [];
  const constrained = !!(road || selected || region !== 'all' || query || category !== 'all');
  const activeRoad = routes.find(r => r.id === road);
  const regionLabel = t(regions.find(r => r.id === region)!.name);
  return <div className="segment-directory">
    <aside className="segment-sidebar" aria-label={t('Find a segment')}>
      <h1 className="page-title">{t('Segments')}</h1>
      <label className="field segment-search"><Search />
        <input type="search" aria-label={t('Search segments')} placeholder={t('Search segments or routes')}
          value={query} onChange={e => { search(e.target.value); focusRoad(''); focusSegment(''); }} />
      </label>
      <h2>{t('Countries')}</h2>
      <div className="region-list">
        {regions.map(({ id, name, flag }) => {
          const count = segments.filter(s => id === 'all' || countryOf(s.routeId) === id).length;
          if (!count && id !== 'all') return null;
          return <button key={id} aria-pressed={region === id} onClick={() => reset(id)}>
            <span aria-hidden="true">{flag ?? (id === 'all' ? <Globe2 /> : <Bookmark />)}</span>
            {t(name)}<small>{count}</small>
          </button>;
        })}
      </div>
      {roads.length > 0 && <>
        <h2>{region === 'local' ? t('Saved routes') : t('Suggested roads')}</h2>
        <div className="suggested-roads">
          {roads.map(route => <CourseButton key={route.id} desc={route} active={road === route.id}
            pick={() => reset(region, road === route.id ? '' : route.id)} />)}
        </div>
      </>}
    </aside>
    <div className="segment-content" ref={content}>
      <div className="segment-inner">
        <div className="split flex-wrap">
          <h2>{activeRoad ? routeTitle(t, activeRoad.id, activeRoad.name) : region === 'all' ? t('All segments') : regionLabel}
            <span className="segment-count">{visible.length}</span></h2>
          <div className="tabs">
            <button aria-pressed={!demo} onClick={() => select(false)}>{t('Sensor rides')}</button>
            <button aria-pressed={demo} onClick={() => select(true)}>{t('Demo rides')}</button>
          </div>
        </div>
        <p className="muted mt-2">{t('Fastest effort per rider in this browser. Each completed lap counts separately in your history.')}</p>
        <div className="segment-types">
          {categories.map(type => <button key={type} aria-pressed={category === type}
            onClick={() => { filter(type); focusSegment(''); }}>
            {type === 'all' ? t('All types') : t(type)}
          </button>)}
          {constrained && <button className="filters-clear" onClick={() => reset()}><X /> {t('Clear filters')}</button>}
        </div>
        {suggestions.length > 0 && <section className="segment-features">
          <h2>{t('Suggested segments')}</h2>
          <div>{suggestions.map(segment => <Suggestion key={segment.id} segment={segment}
            pick={() => { focusSegment(segment.id); if (content.current) content.current.scrollTop = 0; }} />)}</div>
        </section>}
        {!groups.size && <p role="status" className="muted">{t('No matching segments.')}</p>}
        {selected && <button className="minor mb-4" onClick={() => focusSegment('')}><ArrowLeft /> {t('Back to results')}</button>}
        {!idle && <p className="muted mb-4">{t('Finish your current ride to choose another road.')}</p>}
        {Array.from(groups, ([id, group]) => {
          const route = routes.find(d => d.id === id);
          return <section className="road-group" key={id}>
            <div className="split mb-3">
              <div><h2>{routeTitle(t, id, group[0].routeName ?? id)}{id.startsWith('legacy-') && t(' · Earlier course')}</h2>
                {route && <small>{t(route.location)}</small>}</div>
              {(route || roadById.has(id)) && idle && <Link className="minor" to="/" onClick={e => {
                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  const ride = useRideStore.getState();
                  if (route) void ride.loadRoute(route);
                  else void ride.loadRoad(id);
                }
              }}><Bike /> {t('Ride route')}</Link>}
            </div>
            <div className="segment-boards" key={savedId ?? 'no-save'}>
              {group.sort((a, b) => a.startM - b.startM).map(seg => <SegmentCard key={seg.id} segment={seg} demo={demo} />)}
            </div>
          </section>;
        })}
      </div>
    </div>
  </div>;
}
