import { describe, it, expect, vi, afterEach } from 'vitest';
import { geocode, routeBetween, isValidLatLon, straightLine } from './geocode';

afterEach(() => {
  vi.restoreAllMocks();
});

function mockFetchJSON(payload: unknown, ok = true, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok,
      status,
      json: async () => payload,
    })) as unknown as typeof fetch,
  );
}

describe('isValidLatLon', () => {
  it('accepts real coordinates and rejects out-of-range / non-finite', () => {
    expect(isValidLatLon(45.5, -122.6)).toBe(true);
    expect(isValidLatLon(90, 180)).toBe(true);
    expect(isValidLatLon(91, 0)).toBe(false);
    expect(isValidLatLon(0, -181)).toBe(false);
    expect(isValidLatLon(NaN, 0)).toBe(false);
    expect(isValidLatLon(0, Infinity)).toBe(false);
  });
});

describe('geocode', () => {
  it('drops results with invalid coordinates', async () => {
    mockFetchJSON([
      { display_name: 'Good Place', lat: '45.5', lon: '-122.6' },
      { display_name: 'Bad Lat', lat: '999', lon: '0' },
      { display_name: 'Not numeric', lat: 'abc', lon: 'def' },
      { lat: '1', lon: '1' }, // no display name
    ]);
    const results = await geocode('portland');
    expect(results).toHaveLength(1);
    expect(results[0].displayName).toBe('Good Place');
  });

  it('returns [] for a non-array response', async () => {
    mockFetchJSON({ error: 'nope' });
    expect(await geocode('x')).toEqual([]);
  });

  it('returns [] without fetching for an empty query', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy as unknown as typeof fetch);
    expect(await geocode('   ')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('routeBetween', () => {
  const a = { lat: 0, lon: 0 };
  const b = { lat: 0.01, lon: 0.01 };

  it('rejects invalid input coordinates', async () => {
    await expect(routeBetween({ lat: 999, lon: 0 }, b)).rejects.toThrow(/Invalid/);
  });

  it('falls back to a straight line when the response has out-of-range coordinates', async () => {
    mockFetchJSON({
      routes: [{ distance: 1000, geometry: { coordinates: [[0, 0], [200, 95]] } }],
    });
    const path = await routeBetween(a, b);
    expect(path.routed).toBe(false); // fell back
    expect(path.points.length).toBeGreaterThan(1);
  });

  it('uses the OSRM route when the geometry is valid', async () => {
    mockFetchJSON({
      routes: [{ distance: 1500, geometry: { coordinates: [[0, 0], [0.005, 0.005], [0.01, 0.01]] } }],
    });
    const path = await routeBetween(a, b);
    expect(path.routed).toBe(true);
    expect(path.distanceM).toBe(1500);
    expect(path.points).toHaveLength(3);
  });
});

describe('straightLine', () => {
  it('samples between the endpoints', () => {
    const path = straightLine({ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }, 50);
    expect(path.routed).toBe(false);
    expect(path.points[0]).toEqual({ lat: 0, lon: 0 });
    expect(path.points[path.points.length - 1].lon).toBeCloseTo(0.01, 6);
  });
});

it('recognises pasted coordinates locally and reuses an identical manual search', async () => {
  mockFetchJSON([{ display_name: 'Annecy', lat: '45.9', lon: '6.1' }]);
  expect((await geocode('45.900, 6.100'))[0].lat).toBe(45.9);
  expect(await geocode('99.9,6.1')).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  await Promise.all([geocode('Annecy'), geocode('Annecy')]);
  expect(fetch).toHaveBeenCalledTimes(1);
});
