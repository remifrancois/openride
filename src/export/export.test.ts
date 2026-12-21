import { describe, it, expect } from 'vitest';
import type { Activity, RideSample } from '@/models/types';
import { activityToGpx } from './gpx';
import { activityToTcx } from './tcx';
import { activityToFit, fitCrc, toSemicircles, FIT_EPOCH_OFFSET_S } from './fit';
import { buildExport } from './index';

function sample(t: number, km: number): RideSample {
  return {
    t,
    watts: 200,
    km,
    speedKmh: 30,
    velocityMps: 8.33,
    cadenceRpm: 90,
    heartRateBpm: 150,
    gradePercent: 2,
    elevationM: 100 + km * 10,
    position: { lat: 45.5 + km / 1000, lon: 6.5 + km / 1000 },
  };
}

function testActivity(): Activity {
  return {
    id: 'act_test',
    userId: 'u1',
    title: 'Test Ride <&>',
    mode: 'route',
    startedAt: '2026-07-15T10:00:00.000Z',
    summary: {
      distanceKm: 2,
      durationMs: 240_000,
      movingTimeMs: 240_000,
      avgSpeedKmh: 30,
      maxSpeedKmh: 42,
      avgPowerW: 200,
      maxPowerW: 350,
      normalizedPowerW: 210,
      elevationGainM: 20,
      elevationLossM: 0,
      minElevationM: 100,
      maxElevationM: 120,
      avgGradePercent: 2,
      maxGradePercent: 4,
      energyKJ: 48,
      caloriesKcal: 48,
    },
    samples: [sample(0, 0), sample(60_000, 0.5), sample(120_000, 1), sample(240_000, 2)],
    routeCoords: [],
    deviceIds: ['mock'],
  };
}

describe('GPX export', () => {
  it('produces valid GPX with escaped title, elevation, time and power', () => {
    const gpx = activityToGpx(testActivity());
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('Test Ride &lt;&amp;&gt;'); // escaped
    expect(gpx).toContain('lat="45.5000000"');
    expect(gpx).toContain('<ele>100.0</ele>');
    expect(gpx).toContain('<power>200</power>');
    expect(gpx).toContain('<gpxtpx:hr>150</gpxtpx:hr>');
    expect(gpx).toContain('<time>2026-07-15T10:00:00.000Z</time>');
    expect(gpx).toContain('<time>2026-07-15T10:01:00.000Z</time>'); // t=60s
  });
});

describe('TCX export', () => {
  it('produces a Biking activity with watts and lap summary', () => {
    const tcx = activityToTcx(testActivity());
    expect(tcx).toContain('<Activity Sport="Biking">');
    expect(tcx).toContain('<ns3:Watts>200</ns3:Watts>');
    expect(tcx).toContain('<TotalTimeSeconds>240.0</TotalTimeSeconds>');
    expect(tcx).toContain('<DistanceMeters>2000.0</DistanceMeters>');
    expect(tcx).toContain('<ns3:MaxWatts>350</ns3:MaxWatts>');
  });
});

describe('FIT export', () => {
  it('writes a valid header (.FIT magic, sizes) and CRC trailer', () => {
    const fit = activityToFit(testActivity());
    // Header
    expect(fit[0]).toBe(14);
    expect(String.fromCharCode(fit[8], fit[9], fit[10], fit[11])).toBe('.FIT');
    const dv = new DataView(fit.buffer);
    const dataSize = dv.getUint32(4, true);
    expect(fit.length).toBe(14 + dataSize + 2);
    // Header CRC
    expect(dv.getUint16(12, true)).toBe(fitCrc(fit, 0, 12));
    // File CRC (over header + data)
    const fileCrc = fit[fit.length - 2] | (fit[fit.length - 1] << 8);
    expect(fileCrc).toBe(fitCrc(fit, 0, fit.length - 2));
  });

  it('grows with the number of samples (one record message each)', () => {
    const small = activityToFit({ ...testActivity(), samples: [sample(0, 0)] });
    const big = activityToFit(testActivity());
    // 4 samples vs 1 → 3 extra record messages of 1+4+4+4+2+4+2+2+1+1 = 25 bytes.
    expect(big.length - small.length).toBe(3 * 25);
  });

  it('converts coordinates to semicircles and times to the FIT epoch', () => {
    expect(toSemicircles(180)).toBe(2 ** 31);
    expect(toSemicircles(0)).toBe(0);
    expect(toSemicircles(-90)).toBe(-(2 ** 30));
    expect(FIT_EPOCH_OFFSET_S).toBe(631_065_600);
  });
});

describe('buildExport', () => {
  it('produces blobs and safe filenames per format', () => {
    const a = testActivity();
    const gpx = buildExport(a, 'gpx');
    expect(gpx.filename).toBe('test-ride-2026-07-15.gpx');
    expect(gpx.blob.type).toContain('gpx');
    const fit = buildExport(a, 'fit');
    expect(fit.filename.endsWith('.fit')).toBe(true);
    expect(fit.blob.size).toBeGreaterThan(50);
  });
});
