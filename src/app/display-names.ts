import { DEMO_ROUTES } from '@/player/demo-routes';
import { SEED_SEGMENTS } from '@/segments/segment-store';
import { BUILTIN_WORKOUTS } from '@/workouts/model';
import type { SegmentDef } from '@/segments/models';
import type { Translate } from './preferences';

// A GPX filename or custom segment can also be a UI phrase, e.g. "Power".
// Only translate names that belong to the bundled catalog.
export function routeTitle(t: Translate, id: string | undefined, name: string) {
  return DEMO_ROUTES.some(r => r.id === id && r.name === name) ? t(name) : name;
}

export function segmentTitle(t: Translate, segment?: Pick<SegmentDef, 'id' | 'name'>) {
  if (!segment) return '';
  return SEED_SEGMENTS.some(s => s.id === segment.id && s.name === segment.name)
    ? t(segment.name) : segment.name;
}

export function workoutTitle(t: Translate, name: string) {
  return BUILTIN_WORKOUTS.some(w => w.name === name) ? t(name) : name;
}

export function riderName(t: Translate, name: string) {
  return name === 'Rider' ? t('Rider') : name;
}
