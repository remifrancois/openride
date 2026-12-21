import { countries, flag, roadById } from '@/roads/library';
import { routeFromTrack } from '@/elevation/elevation';
import { elevationGainLoss } from '@/models/activity-stats';
import { DEMO_ROUTES, type Country, type RouteDescriptor } from '@/player/demo-routes';
import { routeTitle, segmentTitle } from '@/app/display-names';
import type { Translate } from '@/app/preferences';
import type { SegmentDef } from './models';

export type Region = Country | 'all' | 'local';
export const regions: { id: Region; name: string; flag?: string }[] = [
  { id: 'all', name: 'All countries' },
  ...(Object.keys(countries) as Country[]).map(id => ({ id, name: countries[id], flag: flag(id) })),
  { id: 'local', name: 'Local routes' },
];

export function countryOf(routeId: string): Region {
  const id = routeId.replace(/^legacy-/, '');
  return roadById.get(id)?.country ?? DEMO_ROUTES.find(r => r.id === id)?.country ?? 'local';
}

function normalize(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '');
}

export function matchesSearch(t: Translate, segment: SegmentDef, route: RouteDescriptor | undefined, query: string) {
  if (!query.trim()) return true;
  const country = regions.find(r => r.id === countryOf(segment.routeId))?.name ?? '';
  const name = segment.routeName ?? route?.name ?? '';
  const search = normalize([segmentTitle(t, segment), segment.name, routeTitle(t, segment.routeId, name), name,
    route?.location, t(route?.location ?? ''), country, t(country), t(segment.category ?? '')].join(' '));
  return normalize(query.trim()).split(/\s+/).every(token => search.includes(token));
}

// Offer a mix of climbs, sprints and rolling roads. The IDs are from the
// bundled catalog only. Custom segments and earlier courses keep their boards.
const picks = ['alpe-hairpins', 'maas-sprint', 'park-west', 'lake-kilo', 'coast-north',
  'park-hill', 'lake-duingt', 'alpe-ramps', 'coast-bridge', 'park-sprint', 'alpe-finale'];

export function suggestedSegments(segments: SegmentDef[]) {
  const byId = new Map(segments.map(s => [s.id, s]));
  return picks.map(id => byId.get(id)).filter((s): s is SegmentDef => !!s).slice(0, 3);
}

export function profileFor(segment: SegmentDef, course: RouteDescriptor) {
  const route = routeFromTrack(course.points, course.elevations, course.loop);
  const { startM, endM } = segment;
  const start = route.elevationAt(startM), end = route.elevationAt(endM);
  const z = [start, ...route.vertices.filter(v => v.distanceM > startM && v.distanceM < endM).map(v => v.elevationM), end];
  const ascent = elevationGainLoss(z).gain;
  const grade = 100 * (end - start) / (endM - startM);
  const min = Math.min(...z);
  // Give nearly flat segments a minimum vertical span so small bumps stay small.
  const span = Math.max(12, Math.max(...z) - min);
  const path = Array.from({ length: 101 }, (_, i) => {
    const height = route.elevationAt(startM + (endM - startM) * i / 100);
    return (i ? 'L' : 'M') + (i * 3) + ',' + (55 - (height - min) / span * 49).toFixed(2);
  }).join('');
  return { path, ascent, grade };
}
