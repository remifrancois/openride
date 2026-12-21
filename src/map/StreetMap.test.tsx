import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePreferences } from '@/app/preferences';
import { useRideStore } from '@/player/ride-store';
import { StreetMap } from './StreetMap';

const map = vi.hoisted(() => ({
  ready: new Set<() => void>(),
  locate: vi.fn(),
  paint: vi.fn(),
  source: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({
  default: {
    NavigationControl: class {},
    LngLatBounds: class { extend() { return this; } },
    Marker: class {
      setLngLat(point: number[]) { map.locate(point); return this; }
      addTo() { return this; }
    },
    Map: class {
      getContainer() { return { clientHeight: 420, clientWidth: 850 }; }
      on() {}
      once(_: string, cb: () => void) { map.ready.add(cb); }
      off(_: string, cb: () => void) { map.ready.delete(cb); }
      isStyleLoaded() { return false; }
      getLayer() { return true; }
      setPaintProperty = map.paint;
      getSource() { return undefined; }
      addSource = map.source;
      addControl() {}
      addLayer() {}
      fitBounds() {}
      remove() {}
    },
  },
}));

const initial = useRideStore.getState();
afterEach(() => {
  cleanup();
  useRideStore.setState(initial);
  usePreferences.setState({ language: 'en', theme: 'dark' });
  vi.unstubAllGlobals();
});

it('restores a paused marker and ridden line on map load and language changes', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  usePreferences.setState({ language: 'en', theme: 'dark' });
  useRideStore.setState({
    routeCoords: [[2, 45], [2, 45.01], [2, 45.02]], totalDistanceM: 2200,
    rideState: { ...initial.rideState, status: 'paused', distanceM: 1650, position: { lon: 2, lat: 45.015 } },
  });
  const fallback = vi.fn();
  render(<StreetMap fallback={fallback} />);
  function finishLoading() {
    expect(map.ready.size).toBe(1);
    act(() => { for (const load of map.ready) load(); });
    expect(map.locate).toHaveBeenLastCalledWith([2, 45.015]);
    expect(map.source).toHaveBeenLastCalledWith('route-progress', {
      type: 'geojson',
      data: expect.objectContaining({ geometry: {
        type: 'LineString', coordinates: [[2, 45], [2, 45.01], [2, 45.015]],
      } }),
    });
    map.source.mockClear();
    map.locate.mockClear();
  }
  finishLoading();
  act(() => usePreferences.setState({ language: 'fr' }));
  finishLoading();
  act(() => usePreferences.setState({ theme: 'light' }));
  expect(map.paint).toHaveBeenCalledWith('osm', 'raster-opacity', 1);
  expect(fallback).not.toHaveBeenCalled();
});
