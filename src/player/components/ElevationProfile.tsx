import { segmentTitle } from '@/app/display-names';
import { useTranslation, decimal } from '@/app/preferences';
import { useId, useMemo, useState } from 'react';
import { Mountain } from 'lucide-react';
import { useRideStore } from '../ride-store';

const palette = ['#67b7e7', '#74d5ad', '#cff472', '#ffc069', '#ff8876'];
function colour(grade: number) {
  return palette[grade < -2 ? 0 : grade < 3 ? 1 : grade < 6 ? 2 : grade < 9 ? 3 : 4];
}

function chart(data: Array<[number, number]>, total: number) {
  const values = data.map(p => p[1]);
  const low = Math.min(...values), high = Math.max(...values);
  const points = data.map(([d, h], i) => {
    const [last, prev] = data[Math.max(0, i - 1)];
    const [next, after] = data[Math.min(data.length - 1, i + 1)];
    const grade = 100 * (after - prev) / Math.max(1, next - last);
    return { d, h, grade, x: d / total * 1000, y: 90 - (h - low) * 80 / Math.max(10, high - low) };
  });
  const path = points.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
  return { low, high, points, path };
}

export function ElevationProfile() {
  const t = useTranslation();
  const data = useRideStore(s => s.routeProfile);
  const total = useRideStore(s => s.totalDistanceM);
  const segments = useRideStore(s => s.segments);
  const distance = useRideStore(s => s.rideState.distanceM);
  const live = useRideStore(s => s.rideState.status !== 'idle');
  const [hover, setHover] = useState<number | null>(null);
  const id = 'gradient' + useId().replaceAll(':', '');
  const { low, high, points, path } = useMemo(() => chart(data, total), [data, total]);
  if (!points.length || !total) return null;
  const percent = Math.max(0, Math.min(100, 100 * distance / total));
  const nearest = points.reduce((a, b) => Math.abs(a.x - (hover ?? percent) * 10) < Math.abs(b.x - (hover ?? percent) * 10) ? a : b);
  const segment = segments.find(seg => nearest.d >= seg.startM && nearest.d <= seg.endM);
  return <section className="elevation">
    <div className="profile-header">
      <h3><Mountain /> {t('Elevation')}</h3>
      {live ? <div className="progress-info"><span>{decimal(distance / 1000)} / {decimal(total / 1000)} km</span>
        <strong>{Math.round(percent)}%</strong></div> :
        <div className="legend" aria-label={t('Road gradient')}>
          {['< −2%', '−2–3%', '3–6%', '6–9%', '> 9%'].map((l, i) => <span key={l}><i style={{ background: palette[i] }} />{l}</span>)}
        </div>}
    </div>
    <div className="profile-plot" onPointerLeave={() => setHover(null)} onPointerMove={e => {
      const r = e.currentTarget.getBoundingClientRect();
      setHover(Math.max(0, Math.min(100, (e.clientX - r.left) * 100 / r.width)));
    }}>
      <span className="highest">{Math.round(high)} m</span><span className="lowest">{Math.round(low)} m</span>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img"
        aria-label={t('Elevation profile, ') + Math.round(low) + t(' to ') + Math.round(high) + t(' metres')}>
        <defs>
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
            {points.map((p, i) => <stop key={i} offset={p.x / 1000} stopColor={colour(p.grade)} />)}
          </linearGradient>
        </defs>
        <polygon points={'0,100 ' + path + ' 1000,100'} fill={'url(#' + id + ')'} opacity=".34" />
        <polyline points={path} fill="none" stroke={'url(#' + id + ')'} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        {live && <rect y={0} width={percent * 10} height={100} fill="#101819" opacity=".42" />}
      </svg>
      {segments.map(seg => <div key={seg.id} className="sector" title={segmentTitle(t, seg)}
        style={{ left: 100 * seg.startM / total + '%', width: 100 * seg.distanceM / total + '%' }} />)}
      {[0, 1, 2, 3, 4].map(n => <span key={n} className="axis" style={{ left: n * 25 + '%', transform: 'translateX(-' + (n === 0 ? 0 : n === 4 ? 100 : 50) + '%)' }}>
        {n === 0 ? '0' : decimal(n * total / 4000)} km</span>)}
      {live && <div className="progress-line" style={{ left: percent + '%' }} />}
      {hover != null && <div className="profile-hover" style={{ left: hover + '%' }}>
        <span style={{ transform: 'translateX(-' + hover + '%)' }}>{segment && <b>{segmentTitle(t, segment)}</b>}
          {decimal(nearest.d / 1000, 2)} km · {Math.round(nearest.h)} m · {decimal(nearest.grade)}%</span>
      </div>}
    </div>
  </section>;
}
