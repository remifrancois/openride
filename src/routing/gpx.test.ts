import { describe, it, expect } from 'vitest';
import { parseGpx } from './gpx';
import { routeFromTrack } from '@/elevation/elevation';
import { DEMO_ROUTES } from '@/player/demo-routes';
import { segmentsForRoute } from '@/segments/segment-store';
import { elevationGainLoss } from '@/models/activity-stats';

const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Test hill</name><trkseg>
<trkpt lat="0" lon="0"><ele>100</ele></trkpt>
<trkpt lat="0" lon=".001" />
<trkpt lat="0" lon=".004"><ele>140</ele></trkpt>
</trkseg></trk></gpx>`;

describe('local GPX courses', () => {
  it('uses distance rather than point count when filling missing readings', () => {
    const course = parseGpx(gpx);
    expect(course.name).toBe('Test hill');
    expect(course.elevations?.[1]).toBeCloseTo(110, 5);
    expect(course.id).toBe(parseGpx(gpx.replace('Test hill', 'Renamed')).id);
    expect(course.id).not.toBe(parseGpx(gpx.replace('140', '123')).id);
    const route = routeFromTrack(course.points, course.elevations);
    expect(route.gradeAt(200)).toBeCloseTo(9, 1);
    expect(route.gradeAt(0)).toBeCloseTo(9, 1);
    expect(route.elevationAt(route.totalDistanceM)).toBe(140);
  });

  it('accepts route points without height and recognises closed tracks', () => {
    const course = parseGpx('<gpx><rte><rtept lat="0" lon="0"/><rtept lat="0" lon=".01"/><rtept lat="0" lon=".00005"/></rte></gpx>');
    expect(course.terrain).toBe('flat');
    expect(course.loop).toBe(true);
    expect(course.points[0]).toEqual(course.points.at(-1));
  });

  it('rejects invalid coordinates, gaps, non-tracks and external entities', () => {
    for (const bad of [gpx.replace('lat="0"', 'lat="91"'), gpx.replace('.004', '23'),
      '<not-gpx/>', '<gpx/>', '<!DOCTYPE gpx>' + gpx, gpx.replace('lon=".001"', '')]) {
      expect(() => parseGpx(bad)).toThrow();
    }
  });
});

describe('included courses', () => {
  it('covers every segment, has continuous grade and includes a short option', () => {
    const lengths = DEMO_ROUTES.map(desc => {
      const road = routeFromTrack(desc.points, desc.elevations, desc.loop);
      expect(road.vertices.every(v => Number.isFinite(v.elevationM))).toBe(true);
      const segments = segmentsForRoute(desc.id);
      expect(segments.length).toBeGreaterThan(0);
      expect(segments.every(seg => seg.startM >= 0 && seg.endM <= road.totalDistanceM)).toBe(true);
      const gain = elevationGainLoss(road.vertices.map(v => v.elevationM)).gain;
      if (desc.id === 'alpe') {
        expect(road.totalDistanceM).toBeGreaterThan(13000);
        expect(gain).toBeGreaterThan(1050);
        expect(gain).toBeLessThan(1180);
      }
      if (desc.loop) {
        expect(road.totalDistanceM).toBeGreaterThan(9650);
        expect(road.totalDistanceM).toBeLessThan(9900);
        expect(road.vertices.at(-1)?.elevationM).toBeCloseTo(road.vertices[0].elevationM, 8);
        expect(road.positionAt(0)).toEqual(road.positionAt(road.totalDistanceM));
      }
      return road.totalDistanceM;
    });
    expect(Math.min(...lengths)).toBeLessThan(1500);
  });
});
