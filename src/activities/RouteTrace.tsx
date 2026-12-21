import { useMemo } from 'react';
import { useTranslation } from '@/app/preferences';
import { maxOf, minOf } from '@/models/activity-stats';

export function RouteTrace({ coords }: { coords: Array<[number, number]> }) {
  const t = useTranslation();
  const W = 720;
  const H = 220;
  const path = useMemo(() => {
    if (coords.length < 2) return '';
    const lons = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    const minLon = minOf(lons);
    const maxLon = maxOf(lons);
    const minLat = minOf(lats);
    const maxLat = maxOf(lats);
    const spanLon = maxLon - minLon || 1e-6;
    const spanLat = maxLat - minLat || 1e-6;
    const pad = 16;
    const longitudeScale = Math.cos((minLat + maxLat) * Math.PI / 360);
    const scale = Math.min((W - 2 * pad) / (spanLon * longitudeScale), (H - 2 * pad) / spanLat);
    return coords
      .map(([lon, lat], i) => {
        const x = W / 2 + (lon - (minLon + maxLon) / 2) * scale * longitudeScale;
        const y = H / 2 - (lat - (minLat + maxLat) / 2) * scale;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [coords]);

  if (!path) return null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="activity-trace" role="img" aria-label={t('Route trace')}>
      <path d={path} fill="none" stroke="var(--lime)" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
