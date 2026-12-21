import { ArrowDownRight, ArrowUpRight, Mountain, Route } from 'lucide-react';
import { useTranslation } from '@/app/preferences';
import { lengthLabel } from '@/app/format';
import type { Path } from './routing';

export function RouteProfile({ path, cursor, inspect }: {
  path?: Path; cursor?: number; inspect: (index?: number) => void;
}) {
  const t = useTranslation();
  const hasHeight = !!path?.elevations;
  const samples = path?.profile ?? [];
  const heights = samples.map(p => p.z);
  const high = Math.ceil(Math.max(...heights)), low = Math.floor(Math.min(...heights));
  const xy = heights.map((z, i) => [i * 1000 / (samples.length - 1), 93 - 84 * (z - low) / Math.max(1, high - low)]);
  const line = xy.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ');
  const point = cursor == null ? undefined : samples[cursor];
  return <section className="plan-profile" aria-label={t('Route summary')}>
    <dl>
      <div><dt><Route />{t('Distance')}</dt><dd>{path ? lengthLabel(path.length) : '—'}</dd></div>
      <div><dt><ArrowUpRight />{t('Ascent')}</dt><dd>{hasHeight ? Math.round(path!.gain) + ' m' : '—'}</dd></div>
      <div><dt><ArrowDownRight />{t('Descent')}</dt><dd>{hasHeight ? Math.round(path!.loss) + ' m' : '—'}</dd></div>
    </dl>
    {hasHeight ? <>
      <div className="split"><h3><Mountain />{t('Elevation')}</h3>
        <span className="lime">{point ? lengthLabel(point.distance) + ' · ' + Math.round(point.z) + ' m' : low + ' – ' + high + ' m'}</span>
      </div>
      <div className="plan-elevation" role="slider" aria-label={t('Inspect elevation')} tabIndex={0}
        aria-valuemin={0} aria-valuemax={samples.length - 1} aria-valuenow={cursor ?? 0}
        aria-valuetext={lengthLabel((point ?? samples[0]).distance) + ' · ' + Math.round((point ?? samples[0]).z) + ' m'}
        onKeyDown={e => {
          const i = cursor ?? 0;
          const index = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, ArrowDown: i - 1,
            Home: 0, End: samples.length - 1 }[e.key];
          if (index != null) { e.preventDefault(); inspect(Math.min(samples.length - 1, Math.max(0, index))); }
        }}
        onPointerMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          inspect(Math.round(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * (samples.length - 1)));
        }}
        onPointerLeave={() => inspect()} onBlur={() => inspect()}>
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 10H1000 M0 50H1000 M0 90H1000" stroke="var(--line)" />
          <polygon points={'0,100 ' + line + ' 1000,100'} fill="currentColor" opacity=".25" />
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {point && <path d={'M' + xy[cursor!][0] + ' 0v100'} stroke="var(--lime)" strokeWidth="2" />}
        </svg>
      </div>
      <div className="split muted">{[0, .25, .5, .75, 1].map(f => <span key={f}>{lengthLabel(path!.length * f)}</span>)}</div>
    </> : path && <p className="muted">{t('No elevation data. This route will ride flat.')}</p>}
  </section>;
}
