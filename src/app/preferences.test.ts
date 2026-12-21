import { segmentTitle, routeTitle, workoutTitle } from '@/app/display-names';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { french } from './messages.fr';
import { usePreferences, translate, decimal } from './preferences';
import { SEED_SEGMENTS } from '@/segments/segment-store';
import { DEVICES, DEVICE_CATEGORIES, BROWSER_SUPPORT, PROTOCOLS } from '@/devices/catalog';

afterEach(() => {
  usePreferences.setState({ language: 'en', theme: 'dark' });
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('preferences and UI copy', () => {
  it('restores saved preferences in a fresh session', async () => {
    usePreferences.getState().setLanguage('fr');
    usePreferences.getState().setTheme('light');
    vi.resetModules();
    const next = await import('./preferences');
    expect(next.usePreferences.getState()).toMatchObject({ language: 'fr', theme: 'light' });
  });

  it('defaults to the browser language when supported', async () => {
    localStorage.clear();
    vi.stubGlobal('navigator', { language: 'fr-CA' });
    vi.resetModules();
    expect((await import('./preferences')).usePreferences.getState().language).toBe('fr');
  });

  it('translates bundled items and preserves names chosen by riders', () => {
    usePreferences.setState({ language: 'fr' });
    expect(routeTitle(translate, 'central-park', 'Central Park Loop')).toBe(translate('Central Park Loop'));
    expect(routeTitle(translate, 'gpx-1', 'Power')).toBe('Power');
    expect(segmentTitle(translate, SEED_SEGMENTS[0])).toBe(translate(SEED_SEGMENTS[0].name));
    expect(segmentTitle(translate, { id: 'my-segment', name: 'Lower ramps' })).toBe('Lower ramps');
    expect(workoutTitle(translate, 'Speed')).toBe('Speed');
  });

  it('keeps the placeholders for every message and translates catalog entries', () => {
    const fields = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];
    for (const [en, fr] of Object.entries(french)) {
      expect(fr.trim()).toBeTruthy();
      expect(fields(fr), en).toEqual(fields(en));
    }
    usePreferences.setState({ language: 'fr' });
    const copy = [...DEVICES.map(d => d.notes), ...DEVICE_CATEGORIES.map(c => c.label),
      ...PROTOCOLS.map(p => p.purpose), ...BROWSER_SUPPORT.map(b => b.note), ...SEED_SEGMENTS.map(s => s.name)];
    for (const item of copy) {
      if (item && !['West Drive', 'BLE HRS + ANT+.', 'BLE CSC + ANT+.'].includes(item)) {
        expect(translate(item), item).not.toBe(item);
      }
    }
    expect(decimal(4.5)).toBe('4,5');
    expect(translate('Trainer rejected power target (invalid parameter).')).toContain('puissance cible');
    expect(translate('Demo · ')).toBe('Démo · ');
    expect(translate('Trainer did not confirm stop. Reconnect the device.')).toContain('arrêt');
    expect(translate('Custom rider name')).toBe('Custom rider name');
  });
});
