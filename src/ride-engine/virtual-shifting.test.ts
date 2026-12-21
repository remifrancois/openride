import { describe, it, expect } from 'vitest';
import {
  GEAR_RATIOS,
  DEFAULT_GEAR,
  clampGear,
  gearLabel,
  wheelSpeedMps,
  powerForSpeed,
  virtualShiftTarget,
} from './virtual-shifting';
import { DEFAULT_RIDER } from './types';

describe('gear table', () => {
  it('has 24 strictly increasing ratios from ~1.0 to ~4.55', () => {
    expect(GEAR_RATIOS).toHaveLength(24);
    expect(GEAR_RATIOS[0]).toBeCloseTo(1.0, 2);
    expect(GEAR_RATIOS[23]).toBeCloseTo(4.55, 2);
    for (let i = 1; i < GEAR_RATIOS.length; i++) {
      expect(GEAR_RATIOS[i]).toBeGreaterThan(GEAR_RATIOS[i - 1]);
    }
  });

  it('clamps out-of-range gears and formats labels', () => {
    expect(clampGear(0)).toBe(1);
    expect(clampGear(99)).toBe(24);
    expect(gearLabel(DEFAULT_GEAR)).toMatch(/^12\/24 \(/);
  });
});

describe('wheelSpeedMps', () => {
  it('scales linearly with cadence and gear ratio', () => {
    const slow = wheelSpeedMps(60, 1);
    const fast = wheelSpeedMps(120, 1);
    expect(fast).toBeCloseTo(slow * 2, 6);
    expect(wheelSpeedMps(90, 24)).toBeGreaterThan(wheelSpeedMps(90, 1));
    // 90 rpm in top gear ≈ 4.55 × 2.105 × 1.5 ≈ 14.4 m/s ≈ 52 km/h — plausible.
    expect(wheelSpeedMps(90, 24)).toBeCloseTo(14.37, 1);
  });
});

describe('powerForSpeed', () => {
  it('costs more on steeper grades at the same speed', () => {
    const flat = powerForSpeed(8, 0, DEFAULT_RIDER);
    const climb = powerForSpeed(8, 8, DEFAULT_RIDER);
    expect(climb).toBeGreaterThan(flat * 3);
  });

  it('is zero when not moving and never negative on descents', () => {
    expect(powerForSpeed(0, 0, DEFAULT_RIDER)).toBe(0);
    expect(powerForSpeed(5, -15, DEFAULT_RIDER)).toBeGreaterThanOrEqual(0);
  });
});

describe('virtualShiftTarget', () => {
  it('higher gear at the same cadence demands more power (like a real shift)', () => {
    const low = virtualShiftTarget(90, 8, 0, DEFAULT_RIDER);
    const high = virtualShiftTarget(90, 16, 0, DEFAULT_RIDER);
    expect(high.targetPowerW).toBeGreaterThan(low.targetPowerW);
    expect(high.wheelSpeedMps).toBeGreaterThan(low.wheelSpeedMps);
  });

  it('freewheeling (no cadence) yields zero target, and output is capped', () => {
    expect(virtualShiftTarget(undefined, 12, 0, DEFAULT_RIDER).targetPowerW).toBe(0);
    const spun = virtualShiftTarget(200, 24, 20, DEFAULT_RIDER, 1500);
    expect(spun.targetPowerW).toBeLessThanOrEqual(1500);
  });

  it('produces realistic wattage: 90 rpm, mid-gear, flat ≈ 150–260 W', () => {
    const t = virtualShiftTarget(90, 14, 0, DEFAULT_RIDER);
    expect(t.targetPowerW).toBeGreaterThan(120);
    expect(t.targetPowerW).toBeLessThan(300);
  });
});
