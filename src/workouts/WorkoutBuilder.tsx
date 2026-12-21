import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, Plus, Trash2 } from 'lucide-react';
import { duration } from '@/app/format';
import { useTranslation } from '@/app/preferences';
import { generateId } from '@/lib/id';
import { MAX_FTP_FRACTION, MAX_STEPS, MAX_STEP_SEC, MAX_TOTAL_SEC, MAX_WATTS,
  validateWorkout, type Workout, type WorkoutStep } from './model';
import { analyze, colour, fraction } from './analysis';

interface Interval { seconds: number; value: number; unit: string }
function editStep({ durationSec, target }: WorkoutStep): Interval {
  return { seconds: durationSec, unit: !target ? 'free' : target.type === 'watts' ? 'W' : '%',
    value: !target ? 55 : target.type === 'watts' ? target.value : Math.round(target.value * 10000) / 100 };
}
function asStep({ seconds, value, unit }: Interval): WorkoutStep {
  return { durationSec: seconds, target: unit === 'free' ? null :
    { type: unit === '%' ? 'ftp-fraction' : 'watts', value: unit === '%' ? value / 100 : value } };
}
const maxPower = (s: Interval) => s.unit === '%' ? MAX_FTP_FRACTION * 100 : MAX_WATTS;
const defaultStep = { seconds: 300, value: 55, unit: '%' };

interface Props { source?: Workout; ftp: number; onSave: (workout: Workout) => void; cancel: () => void }

export function WorkoutBuilder({ source, ftp, onSave, cancel }: Props) {
  const t = useTranslation();
  const [name, rename] = useState(!source ? '' : source.zone ? t(source.name) + ' · ' + t('Copy') : source.name);
  const [steps, setSteps] = useState(() => source?.steps.map(editStep) ?? [defaultStep]);
  const [active, select] = useState(0);
  const drag = useRef<{ y: number; index: number; value: number; scale: number }>();
  const chart = useRef<HTMLDivElement>(null);
  const s = steps[active];
  const draft = { id: 'preview', name, steps: steps.map(asStep) };
  const total = steps.reduce((sum, step) => sum + step.seconds, 0);
  const valid = total <= MAX_TOTAL_SEC && steps.every(step =>
    step.seconds >= 1 && Number.isInteger(step.seconds) && step.seconds <= MAX_STEP_SEC &&
    (step.unit === 'free' || step.value >= 0 && step.value <= maxPower(step)));
  const stats = valid ? analyze(draft, ftp) : null;
  const ceiling = Math.max(1.5, ...draft.steps.map(step => fraction(step.target, ftp)));
  function focus(i: number) {
    select(i);
    requestAnimationFrame(() => chart.current?.children[i]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
  }
  function update(i: number, patch: Partial<Interval>) {
    setSteps(prev => prev.map((step, index) => i === index ? { ...step, ...patch } : step));
  }
  function move(to: number) {
    const next = [...steps];
    next.splice(active, 1);
    next.splice(to, 0, s);
    setSteps(next);
    focus(to);
  }
  function insert(step: Interval) {
    setSteps([...steps.slice(0, active + 1), { ...step }, ...steps.slice(active + 1)]);
    focus(active + 1);
  }
  return <form className="stack workout-builder" onSubmit={e => {
    e.preventDefault();
    if (!valid || !name.trim()) return;
    const id = source && !source.zone ? source.id : generateId('custom');
    onSave(validateWorkout({ ...draft, id }));
  }}>
    <label className="field">{t('Workout name')}<input maxLength={80} required value={name} onChange={e => rename(e.target.value)} /></label>
    <div className="split builder-summary">
      <strong>{duration(Math.max(0, total) * 1000)}</strong>
      <span>{t('{n} steps', { n: steps.length })}</span>
      <span>{stats?.tss != null ? '≈ ' + stats.tss + ' TSS' : '— TSS'}</span>
    </div>
    <div className="block-plot" ref={chart} aria-label={t('Workout timeline')} role="group">
      {draft.steps.map((step, i) => {
        const f = fraction(step.target, ftp);
        const title = t('Step {n}', { n: i + 1 }) + ' · ' + duration(step.durationSec * 1000) + ' · ' +
          (step.target ? Math.round(f * ftp) + ' W' : t('Free ride'));
        return <button type="button" key={i} style={{ flexGrow: Math.max(1, step.durationSec) }}
          aria-label={title} title={title} aria-pressed={i === active} onClick={() => select(i)}
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0) return;
            select(i);
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, index: i, value: steps[i].value, scale: ceiling };
          }}
          onPointerMove={e => {
            const start = drag.current;
            if (!start || !step.target || start.index !== i || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const change = (start.y - e.clientY) / e.currentTarget.clientHeight;
            const value = start.value + change * start.scale * (steps[i].unit === '%' ? 100 : ftp);
            update(i, { value: Math.round(Math.max(0, Math.min(maxPower(steps[i]), value))) });
          }}
          onLostPointerCapture={() => { drag.current = undefined; }}>
          <i style={{ height: Math.max(5, f / ceiling * 100) + '%', background: colour(f) }} />
        </button>;
      })}
    </div>
    <small>{t('Select a block or drag it up and down to change power.')}</small>
    <div className="split">
      <strong>{t('Step {n}', { n: active + 1 })}</strong>
      <div className="inline-controls">
        <button type="button" className="icon-btn" disabled={!active} onClick={() => move(active - 1)}
          aria-label={t('Move earlier')} title={t('Move earlier')}><ArrowLeft /></button>
        <button type="button" className="icon-btn" disabled={active === steps.length - 1} onClick={() => move(active + 1)}
          aria-label={t('Move later')} title={t('Move later')}><ArrowRight /></button>
        <button type="button" className="icon-btn" disabled={steps.length >= MAX_STEPS} onClick={() => insert(s)}
          aria-label={t('Duplicate step')} title={t('Duplicate step')}><Copy /></button>
        <button className="icon-btn" type="button" aria-label={t('Remove step {n}', { n: active + 1 })}
          disabled={steps.length === 1} onClick={() => {
            setSteps(steps.filter((_, j) => j !== active)); focus(Math.max(0, active - 1));
          }}><Trash2 /></button>
      </div>
    </div>
    <div className="custom-interval">
      <label className="field">{t('Seconds')}<input type="number" min={1} max={MAX_STEP_SEC} required value={s.seconds || ''}
        onChange={e => update(active, { seconds: Number(e.target.value) })} /></label>
      <label className="field">{t('Target')}<input type="number" disabled={s.unit === 'free'} required min={0}
        max={maxPower(s)} step="any" value={s.unit === 'free' ? '' : s.value}
        onChange={e => update(active, { value: Number(e.target.value) })} /></label>
      <label className="field">{t('Unit')}<select value={s.unit} onChange={e => {
        const unit = e.target.value;
        const watts = s.unit === 'W' ? s.value : s.value * ftp / 100;
        const value = unit === 'W' ? Math.min(MAX_WATTS, Math.round(watts)) : Math.min(300, Math.round(watts * 100 / ftp));
        update(active, { unit, value });
      }}>
        <option value="%">% FTP</option><option value="W">W</option><option value="free">{t('Free')}</option>
      </select></label>
    </div>
    <button className="minor" type="button" disabled={steps.length >= MAX_STEPS} onClick={() => insert({ ...defaultStep, seconds: s.seconds })}>
      <Plus />{t('Add interval')}</button>
    {!valid && <p className="warning" role="alert">{t(total > MAX_TOTAL_SEC ? 'Workout exceeds 8 hours' : 'Invalid workout settings.')}</p>}
    <div className="field-pair"><button className="outline" type="button" onClick={cancel}>{t('Cancel')}</button>
      <button className="primary" disabled={!valid || !name.trim()}>{t('Save workout')}</button></div>
  </form>;
}
