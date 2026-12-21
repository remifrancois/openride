import { useEffect, useRef, useState } from 'react';
import type { Itinerary, StoredRoute } from '@/models/types';
import { describe, findPlaces, planRoad, problem, type Path, type PlaceType, type Poi } from './routing';

const noRoutes: Path[] = [];
const noPois: Poi[] = [];

type Routes = { plan: Itinerary; paths: Path[]; active?: Path; error?: string; comparing?: boolean; compared?: boolean };

export function useDirections(plan: Itinerary, saved?: StoredRoute) {
  const [results, set] = useState<Routes>();
  const [attempt, retry] = useState(0);
  const comparison = useRef<AbortController>();
  const issue = problem(plan);
  // Discard the previous course immediately, including during the debounce.
  const current = results?.plan === plan ? results : undefined;
  useEffect(() => {
    if (issue) { set(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    async function calculate() {
      try {
        const path = saved?.itinerary === plan
          ? describe(saved.points, saved.elevations, saved.loop)
          : await planRoad(plan, 0, signal);
        if (!signal.aborted) set({ plan, paths: [path], active: path });
      } catch {
        if (!signal.aborted) set({ plan, paths: [], error: 'Route unavailable. Check your points and connection or try direct lines.' });
      }
    }
    const delay = plan.profile === 'direct' || saved?.itinerary === plan ? 0 : 550;
    const timer = setTimeout(calculate, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
      comparison.current?.abort();
    };
  }, [plan, saved, issue, attempt]);

  async function compare() {
    if (!current?.active || current.comparing || plan.profile === 'direct') return;
    comparison.current?.abort();
    const controller = new AbortController();
    comparison.current = controller;
    set({ ...current, comparing: true, error: undefined });
    const paths = [...current.paths];
    let failed = false;
    for (const index of [1, 2]) {
      try {
        const next = await planRoad(plan, index, controller.signal);
        if (!paths.some(p => p.id === next.id)) paths.push(next);
      } catch { failed = true; }
      if (controller.signal.aborted) return;
    }
    set(s => s?.plan === plan ? {
      ...s, paths, comparing: false, compared: !failed,
      error: failed ? 'Some alternatives are unavailable.' : paths.length === 1 ? 'No other distinct routes found.' : undefined,
    } : s);
  }

  return {
    active: current?.active, paths: current?.paths ?? noRoutes, issue, error: current?.error,
    pending: !issue && !current, compare, comparing: current?.comparing, compared: current?.compared,
    select: (active: Path) => set(s => s?.paths.includes(active) ? { ...s, active } : s),
    retry: () => { set(undefined); retry(n => n + 1); },
  };
}

export function usePlaces(path?: Path) {
  const [type, change] = useState<PlaceType>('drinking_water');
  const [result, set] = useState<{ path: Path; items: Poi[]; status?: string; busy?: boolean }>();
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), [path, type]);
  async function search() {
    if (!path) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    set({ path, items: noPois, busy: true });
    try {
      const items = await findPlaces(path, type, controller.signal);
      if (!controller.signal.aborted) set({ path, items, status: items.length ? undefined : 'No places found nearby.' });
    } catch {
      if (!controller.signal.aborted) set({ path, items: noPois, status: 'Places unavailable. Try again later.' });
    }
  }
  const current = result?.path === path ? result : undefined;
  return {
    type, search, busy: current?.busy, items: current?.items ?? noPois, status: current?.status,
    select: (next: PlaceType) => { set(undefined); change(next); },
  };
}
