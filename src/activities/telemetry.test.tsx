import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RideSample } from '@/models/types';
import { usePreferences } from '@/app/preferences';
import { clip, nearest, powerBests, series } from './telemetry';
import { TelemetryAnalysis } from './TelemetryAnalysis';

function sample(t: number, watts = 200): RideSample {
  return { t, watts, speedKmh: 36, velocityMps: 10, km: t / 100000, gradePercent: -1,
    elevationM: 120 - t / 10000, position: { lat: 46, lon: 6 } };
}

afterEach(() => {
  cleanup();
  usePreferences.setState({ language: 'en' });
  vi.unstubAllGlobals();
});

describe('ride analysis', () => {
  it('integrates time-weighted watts and interpolates a partial first second', () => {
    const samples = [sample(0, 0), sample(1000, 100), sample(1900, 190), sample(5500, 550)];
    const [best] = powerBests(samples);
    expect(best).toEqual({ start: 500, end: 5500, watts: 300, seconds: 5 });
    const window = clip(samples, best);
    expect(window[0]).toMatchObject({ t: 500, watts: 50, km: 0.005 });
    expect(series(window, 'watts', 't')?.mean).toBe(300);
    expect(series(samples, 'speedKmh', 'km')?.mean).toBeCloseTo(36);
    expect(powerBests(samples.slice(0, 3))).toEqual([]);
  });

  it('keeps short spikes, bounds long traces, and breaks the line across sensor gaps', () => {
    const long = Array.from({ length: 43200 }, (_, i) => sample(1000 * i, i === 23456 ? 800 : 25));
    const chart = series(long, 'watts', 't')!;
    expect(chart.max).toBe(800);
    expect(chart.line).toContain(',' + chart.y(800).toFixed(2));
    expect(chart.line.split('L').length).toBeLessThan(2100);
    const gap = long.slice(0, 5).map((s, i) => ({ ...s, heartRateBpm: [100, 120, undefined, 132, 140][i] }));
    const hr = series(gap, 'heartRateBpm', 't')!;
    expect(hr.line.match(/M/g)).toHaveLength(2);
    expect(hr.mean).toBe(123);
    expect(series(gap, 'cadenceRpm', 'km')).toBeNull();
    expect(nearest(gap, 't', 1750)).toBe(2);
    expect(nearest(gap, 'km', 0.029)).toBe(3);
  });

  it('links all charts to the same keyboard cursor and allows zooming into a best effort', () => {
    const samples = Array.from({ length: 75 }, (_, i) => ({ ...sample(i * 1000, i < 10 ? 90 : 230), cadenceRpm: 75 + i }));
    render(<TelemetryAnalysis samples={samples} ftp={210} />);
    const button = (name: string | RegExp) => screen.getByRole('button', { name });
    expect(screen.getByText('FTP 210 W')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Heart rate' })).toBeNull();
    fireEvent.click(button('Distance'));
    expect(button('Distance').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Grade'));
    expect(screen.getByRole('img', { name: 'Grade over the ride' })).toBeTruthy();
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuetext')).toContain('Cadence 149 rpm');
    expect(slider.getAttribute('aria-valuetext')).toContain('Power 230 W');
    fireEvent.click(button(/1 min/));
    expect(slider.getAttribute('aria-valuemax')).toBe('60');
    fireEvent.click(button('Reset zoom'));
    expect(slider.getAttribute('aria-valuemax')).toBe('74');
  });

  it('zooms a dragged selection and safely handles a stationary ride in French', () => {
    usePreferences.setState({ language: 'fr' });
    const samples = Array.from({ length: 21 }, (_, i) => ({ ...sample(i * 1000), km: 0, speedKmh: 0 }));
    const { container } = render(<TelemetryAnalysis samples={samples} />);
    expect(screen.getByRole('button', { name: 'Distance' }).hasAttribute('disabled')).toBe(true);
    const slider = screen.getByRole('slider');
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({ left: 20, width: 100 } as DOMRect);
    slider.setPointerCapture = vi.fn();
    vi.stubGlobal('PointerEvent', class extends MouseEvent { isPrimary = true; pointerId = 1; });
    fireEvent.pointerDown(slider, { clientX: 45, button: 0 });
    fireEvent.pointerMove(slider, { clientX: 95 });
    fireEvent.pointerUp(slider, { clientX: 95 });
    expect(slider.getAttribute('aria-valuemax')).toBe('10');
    expect(screen.getByText('Vue complète')).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    fireEvent.keyDown(slider, { key: 'Escape' });
    expect(slider.getAttribute('aria-valuemax')).toBe('20');
  });
});
