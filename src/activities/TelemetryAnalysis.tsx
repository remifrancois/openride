import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChartNoAxesCombined, RotateCcw, Zap } from 'lucide-react';
import { decimal, useTranslation } from '@/app/preferences';
import { duration, lengthLabel } from '@/app/format';
import type { RideSample } from '@/models/types';
import { clip, metrics, nearest, powerBests, reading, series, type Axis, type Field, type Interval, type Metric } from './telemetry';

function Chart({ samples, metric, axis, ftp, cursor, selection }: {
  samples: RideSample[]; metric: Metric; axis: Axis; ftp?: number;
  cursor?: number; selection?: [number, number];
}) {
  const t = useTranslation();
  const id = useId();
  const { key, precision, label } = metric;
  const unit = t(metric.unit);
  const data = useMemo(() => series(samples, key, axis, ftp), [samples, key, axis, ftp]);
  const active = cursor == null ? undefined : samples[cursor];
  const value = active ? reading(active, key) : data?.mean;
  const fmt = (v?: number) => v == null ? '—' : decimal(v, precision);
  return <div className="tele-row" data-field={key}>
    <div className="tele-readout">
      <strong>{t(label)}</strong>
      <div><b>{fmt(value)}</b> {unit}</div>
      {data && <small>{t('Avg.')} {fmt(data.mean)} · {t('Max')} {fmt(data.max)}</small>}
    </div>
    {!data ? <small>{t('No readings in this interval')}</small> : <div className="tele-plot">
      <span className="tele-top">{data.ceiling}</span><span className="tele-base">{data.floor}</span>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img"
        aria-label={t('{label} over the ride', { label: t(label) })}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".33" />
            <stop offset="100%" stopColor="currentColor" stopOpacity=".03" />
          </linearGradient>
        </defs>
        <path d={data.fill} fill={'url(#' + id + ')'} />
        {data.mean != null && <path d={'M0 ' + data.y(data.mean) + 'H1000'} stroke="currentColor"
          strokeDasharray="4 4" opacity=".8" vectorEffect="non-scaling-stroke" />}
        <path d={data.line} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"
          strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {data.ref && <span className="ftp-ref" style={{ top: data.y(data.ref) + '%' }}><b>FTP {data.ref} W</b></span>}
      {selection && <i className="tele-selection" style={{ left: selection[0] + '%', width: selection[1] + '%' }} />}
      {active && <i className="tele-cursor" style={{ left: percent(samples, axis, active) + '%' }}>
        {value != null && <i style={{ top: data.y(value) + '%' }} />}</i>}
    </div>}
  </div>;
}

function percent(samples: RideSample[], axis: Axis, sample: RideSample) {
  return 100 * (sample[axis] - samples[0][axis]) / (samples[samples.length - 1][axis] - samples[0][axis] || 1);
}

function distanceAt(km: number) {
  return km < 1 ? Math.round(km * 1000) + ' m' : decimal(km, 2) + ' km';
}

export function TelemetryAnalysis({ samples, ftp }: { samples: RideSample[]; ftp?: number }) {
  const t = useTranslation();
  const [basis, setBasis] = useState<Axis>('t');
  const [interval, focus] = useState<Interval | null>(null);
  const [cursor, inspect] = useState<number>();
  const [anchor, mark] = useState<number>();
  const [hidden, hide] = useState<Field[]>(['gradePercent']);
  const available = useMemo(() => metrics.filter(m => samples.some(s => reading(s, m.key) != null)), [samples]);
  const bests = useMemo(() => powerBests(samples), [samples]);
  const view = useMemo(() => clip(samples, interval), [samples, interval]);
  if (view.length < 2) return <section className="mt-8"><h2>{t('Telemetry')}</h2>
    <p className="muted mt-2">{t('Not enough samples to chart this ride.')}</p></section>;

  const first = view[0], last = view[view.length - 1];
  const axis = last.km > first.km ? basis : 't';
  const span = last[axis] - first[axis];
  const current = cursor == null ? undefined : view[cursor];
  const active = available.filter(m => !hidden.includes(m.key));
  const select = (window: Interval | null) => { focus(window); inspect(undefined); mark(undefined); };
  const lower = anchor != null && cursor != null ? Math.min(anchor, cursor) : 0;
  const upper = anchor != null && cursor != null ? Math.max(anchor, cursor) : 0;
  const start = percent(view, axis, view[lower]);
  const selection: [number, number] | undefined = lower < upper ? [start, percent(view, axis, view[upper]) - start] : undefined;

  function pointerIndex(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    return nearest(view, axis, first[axis] + frac * span);
  }

  function keyboard(e: KeyboardEvent) {
    const i = cursor ?? 0;
    const step = e.shiftKey ? 10 : 1;
    const keys: Record<string, number> = {
      ArrowLeft: i - step, ArrowDown: i - step, ArrowRight: i + step, ArrowUp: i + step,
      Home: 0, End: view.length - 1,
    };
    if (e.key === 'Escape') { select(null); return; }
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    inspect(Math.max(0, Math.min(view.length - 1, keys[e.key])));
  }

  const readout = current && duration(current.t, true) + ' · ' + distanceAt(current.km);
  const info = active.map(({ key, label, precision, unit }) => {
    const n = reading(current ?? first, key);
    return t(label) + ' ' + (n == null ? '—' : decimal(n, precision) + ' ' + t(unit));
  });
  return <section className="analysis" aria-label={t('Telemetry')}>
    <div className="split flex-wrap">
      <h2><ChartNoAxesCombined /> {t('Telemetry')}</h2>
      <div className="tabs">
        <button aria-pressed={axis === 't'} onClick={() => setBasis('t')}>{t('Time')}</button>
        <button aria-pressed={axis === 'km'} disabled={last.km <= first.km} onClick={() => setBasis('km')}>{t('Distance')}</button>
      </div>
    </div>
    {bests.length > 0 && <div className="power-bests">
      <h3><Zap /> {t('Best average power')}</h3>
      <div>{bests.map(best => {
        const picked = interval?.start === best.start && interval.end === best.end;
        const period = best.seconds < 60 ? best.seconds + ' s' : best.seconds / 60 + ' min';
        return <button key={best.seconds} aria-pressed={picked}
          title={t('Inspect interval')} onClick={() => {
            select(picked ? null : best);
            hide(h => h.filter(k => k !== 'watts'));
          }}>
          <span>{period}</span><strong>{best.watts} W</strong>
          <small>{duration(best.start)} – {duration(best.end)}</small>
        </button>;
      })}</div>
    </div>}
    <div className="tele-switches">
      {available.map(({ key, label }) => {
        const enabled = !hidden.includes(key);
        return <button key={key} aria-pressed={enabled} data-field={key} disabled={enabled && active.length === 1}
          onClick={() => hide(enabled ? [...hidden, key] : hidden.filter(k => k !== key))}>
          <i /> {t(label)}
        </button>;
      })}
    </div>
    <div className="tele-status">
      <strong>{readout || (interval ? t('Selected interval') : t('Whole ride'))}</strong>
      <span>{duration(first.t, true)} – {duration(last.t, true)} · {lengthLabel((last.km - first.km) * 1000)}</span>
      {interval && <button className="minor" onClick={() => select(null)}><RotateCcw /> {t('Reset zoom')}</button>}
    </div>
    <div className="tele-charts">
      {active.map(metric => <Chart key={metric.key} metric={metric} samples={view} cursor={cursor}
        selection={selection} axis={axis} ftp={ftp} />)}
      <div className="tele-track" role="slider" aria-label={t('Inspect ride samples')}
        aria-valuemin={0} aria-valuemax={view.length - 1} aria-valuenow={cursor ?? 0}
        aria-valuetext={[readout || duration(first.t), ...info].join(', ')} tabIndex={0}
        onKeyDown={keyboard} onFocus={() => inspect(i => i ?? 0)} onBlur={() => { inspect(undefined); mark(undefined); }}
        onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary) return;
          const i = pointerIndex(e);
          if (i == null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          mark(i); inspect(i);
        }}
        onPointerMove={e => { if (e.isPrimary) inspect(pointerIndex(e)); }}
        onPointerLeave={e => { if (anchor == null && e.pointerType === 'mouse') inspect(undefined); }}
        onPointerCancel={() => { mark(undefined); inspect(undefined); }}
        onLostPointerCapture={() => mark(undefined)}
        onPointerUp={e => {
          const i = pointerIndex(e);
          if (i == null || anchor == null) return;
          mark(undefined);
          if (Math.abs(percent(view, axis, view[i]) - percent(view, axis, view[anchor])) > 1) {
            select({ start: view[Math.min(i, anchor)].t, end: view[Math.max(i, anchor)].t });
          }
        }} />
    </div>
    <div className="tele-ticks">{[0, 0.25, 0.5, 0.75, 1].map(f => {
      const n = first[axis] + span * f;
      return <span key={f}>{axis === 't' ? duration(n, span < 10000) : distanceAt(n)}</span>;
    })}</div>
    <p className="muted">{t('Move across the charts or use the arrow keys to inspect readings. Drag to zoom. Dashed lines show averages.')}</p>
  </section>;
}
