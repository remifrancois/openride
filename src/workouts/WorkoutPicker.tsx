import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileUp, Plus, Trash2, Volume2 } from 'lucide-react';
import { duration } from '@/app/format';
import { decimal, useTranslation } from '@/app/preferences';
import { readJSON, writeJSONChecked } from '@/lib/storage';
import { WorkoutBuilder } from './WorkoutBuilder';
import { parseWorkout } from './import';
import { analyze, colour, durationOptions, filterPlans, fraction, sortOptions } from './analysis';
import { isAssessment, ZONES } from './collection';
import { useRaceStore } from '@/multiplayer/race-store';
import { useRideStore } from '@/player/ride-store';
import { useRiderStore } from '@/rider/rider-store';
import { activateSounds, useAlerts } from './alerts';
import { BUILTIN_WORKOUTS, RAMP_ID, validateWorkout, workoutTotalSec, type Workout } from './model';
import { useWorkoutStore } from './workout-store';

function Intervals({ workout, ftp }: { workout: Workout; ftp: number }) {
  const ceiling = Math.max(1.4, ...workout.steps.map(s => fraction(s.target, ftp)));
  const total = workoutTotalSec(workout);
  let offset = 0;
  return <svg className="intervals" aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none">
    {workout.steps.map(({ durationSec, target }, i) => {
      const f = fraction(target, ftp);
      const height = Math.max(3, f / ceiling * 40);
      const x = offset;
      offset += durationSec * 100 / total;
      return <rect key={i} x={x} y={40 - height} width={offset - x} height={height} fill={colour(f)} />;
    })}
  </svg>;
}

function SoundSettings() {
  const t = useTranslation();
  const rider = useRiderStore(s => s.user.id);
  const a = useAlerts();
  const [limit, set] = useState(String(a.limit ?? 160));
  return <section className="session-alerts">
    <label className="toggle"><Volume2 />{t('Sound')}<input type="checkbox" checked={a.sound}
      onChange={e => { a.update(rider, { sound: e.target.checked }); activateSounds(); }} /></label>
    <label className="toggle">{t('Interval countdown')}<input type="checkbox" checked={a.countdown}
      onChange={e => a.update(rider, { countdown: e.target.checked })} /></label>
    <div className="alarm-limit">
      <label className="toggle">{t('Heart rate alarm above')}<input type="checkbox" checked={a.limit != null}
        onChange={e => a.update(rider, { limit: e.target.checked ? Number(limit) : null })} /></label>
      <input type="number" min={60} max={240} step={1} aria-label={t('Heart rate threshold')} value={limit}
        disabled={a.limit == null} onBlur={() => set(String(a.limit ?? 160))}
        onChange={e => {
          const n = e.target.valueAsNumber;
          set(e.target.value);
          if (e.target.validity.valid && Number.isInteger(n)) a.update(rider, { limit: n });
        }} /> bpm
    </div>
    {a.limit != null && <small>{t('Requires live heart rate readings. Alerts are for training only.')}</small>}
  </section>;
}

function readPlans(key: string) {
  const items = readJSON<Workout[]>(key, []);
  if (!Array.isArray(items)) return [];
  return items.flatMap(item => {
    try { return typeof item.id === 'string' && !item.id.startsWith('builtin-') ? [validateWorkout(item)] : []; }
    catch { return []; }
  });
}

export const WorkoutPicker = memo(function WorkoutPicker() {
  const t = useTranslation();
  const ws = useWorkoutStore();
  const ftp = useRideStore(s => s.ftpWatts);
  const erg = useRideStore(s => s.useMock || s.trainerCaps?.erg);
  const race = useRaceStore(r => r.inRace || r.joining);
  const rider = useRiderStore(s => s.user.id);
  const key = 'openride-plans-' + rider;
  const [saved, update] = useState(() => readPlans(key));
  const [editor, edit] = useState<{ source?: Workout }>();
  const [err, setErr] = useState('');
  const [drag, highlight] = useState(false);
  const [loading, busy] = useState(false);
  const [zone, setZone] = useState('');
  const [length, setLength] = useState(0);
  const [sort, setSort] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const plans = useMemo(() => [...saved, ...BUILTIN_WORKOUTS].map(w => analyze(w, ftp)), [saved, ftp]);
  const filtered = useMemo(() => filterPlans(plans, zone, length, sort), [plans, zone, length, sort]);
  const selected = plans.find(p => p.workout.id === ws.workout?.id);

  useEffect(() => {
    // The setup sidebar and the trainer settings dialog can both be open.
    const refresh = () => update(readPlans(key));
    window.addEventListener('openride-plans', refresh);
    return () => window.removeEventListener('openride-plans', refresh);
  }, [key]);
  useEffect(() => { if (list.current) list.current.scrollTop = 0; }, [zone, length, sort, saved]);

  function store(plans: Workout[]) {
    if (!writeJSONChecked(key, plans)) { setErr('Could not save your workout library.'); return false; }
    window.dispatchEvent(new Event('openride-plans'));
    setErr('');
    return true;
  }
  function save(workouts: Workout[]) {
    if (rider !== useRiderStore.getState().user.id || useRaceStore.getState().inRace ||
        useRaceStore.getState().joining || useRideStore.getState().rideState.status !== 'idle') return;
    if (store([...workouts, ...readPlans(key).filter(p => !workouts.some(w => w.id === p.id))])) {
      ws.select(workouts[0]);
      edit(undefined);
      setZone(''); setLength(0); setSort(0);
    }
  }
  async function load(files: File[]) {
    if (!files.length || loading || race || editor) return;
    setErr('');
    busy(true);
    try {
      if (files.some(file => file.size > 1_000_000)) throw Error('Workout exceeds 1 MB.');
      if (files.length > 20) throw Error('Import up to 20 files at once.');
      const workouts: Workout[] = [];
      for (const file of files) workouts.push(parseWorkout(await file.text(), file.name));
      save(workouts);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Unable to open workout.'); }
    finally { busy(false); }
  }
  function newPlan(source?: Workout) { setErr(''); edit({ source }); }
  return <div className={'workout-picks' + (drag ? ' dropping' : '')}
    onDragOver={e => { e.preventDefault(); if (!editor && !race) highlight(true); }}
    onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) highlight(false); }}
    onDrop={e => { e.preventDefault(); highlight(false); void load(Array.from(e.dataTransfer.files)); }}>
    <div className="split"><h2>{editor ? editor.source ? t('Edit workout') : t('New workout') : t('Workouts')}</h2>
      <small>FTP · {ftp} W</small></div>
    {race ? <p className="muted">{t('Leave the race to select a workout.')}</p> : editor
      ? <WorkoutBuilder source={editor.source} ftp={ftp} onSave={w => save([w])} cancel={() => edit(undefined)} />
      : <>
        <div className="field-pair">
          <button className="minor" disabled={loading} onClick={() => newPlan()}><Plus />{t('New workout')}</button>
          <button className="minor" disabled={loading} onClick={() => input.current?.click()}><FileUp />{t('Import file')}</button>
          <input ref={input} hidden type="file" accept=".zwo,.mrc,.erg" multiple aria-label={t('Workout file')}
            onChange={e => { void load(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </div>
        <div className="drop-plans">{loading ? t('Importing…') : t('Drop .zwo, .mrc or .erg files here')}</div>
        <button className="option" aria-pressed={!ws.workout} onClick={() => ws.clear()}>{t('No workout')}{!ws.workout && <Check />}</button>
        <div className="plan-filters">
          <select aria-label={t('Workout zone')} value={zone} onChange={e => setZone(e.target.value)}>
            <option value="">{t('All zones')}</option>
            <option value="Mine">{t('My workouts')}</option>
            {[...ZONES, 'Free ride'].map(z => <option key={z} value={z}>{t(z)}</option>)}
          </select>
          <select aria-label={t('Workout duration')} value={length} onChange={e => setLength(Number(e.target.value))}>
            {durationOptions.map((option, i) => <option key={i} value={i}>{t(option)}</option>)}
          </select>
          <select aria-label={t('Sort workouts')} value={sort} onChange={e => setSort(Number(e.target.value))}>
            {sortOptions.map((option, i) => <option key={i} value={i}>{t(option)}</option>)}
          </select>
          <small aria-live="polite">{t('{n} workouts', { n: filtered.length })}</small>
        </div>
        {selected && <div className="plan-detail" key={selected.workout.id}>
          <div className="split">
            <strong>{selected.workout.zone ? t(selected.workout.name) : selected.workout.name}</strong>
            {!isAssessment(selected.workout.id) && <button className="minor" disabled={loading} onClick={() => newPlan(selected.workout)}>
              {selected.workout.zone ? t('Customize') : t('Edit workout')}</button>}
          </div>
          {selected.workout.description && <p>{selected.workout.zone ? t(selected.workout.description) : selected.workout.description}</p>}
          {selected.workout.id === RAMP_ID && <p>{t('Use a power meter or smart trainer to set FTP from your best recorded minute.')}</p>}
          <details>
            <summary>{t('Interval details')}</summary>
            {selected.workout.steps.map((step, i) => <div className="split" key={i}>
              <span>{i + 1} · {duration(step.durationSec * 1000)}</span>
              <span>{step.target ? Math.round(fraction(step.target, ftp) * ftp) + ' W' : t('Free ride')}</span>
            </div>)}
            <p>{t('Workouts repeat the course until the last interval ends.')} {erg
              ? t('Power targets use ERG control.') : t('Follow the on-screen power targets manually.')}</p>
          </details>
        </div>}
        <div ref={list} className="plan-list">
          {filtered.length === 0 && <p className="muted">{t('No workouts match these filters.')}</p>}
          {filtered.map(({ workout: w, seconds, tss, difficulty, zone }) => {
            const active = ws.workout?.id === w.id;
            const name = w.zone ? t(w.name) : w.name;
            return <div key={w.id} className="plan-row">
              <button className="option" aria-pressed={active} onClick={() => ws.select(w)}>
                <Intervals workout={w} ftp={ftp} />
                <span>{name}
                  <small>{w.id === RAMP_ID ? t('Until you stop · +20 W per minute') :
                    duration(seconds * 1000) + ' · ' + t('{n} steps', { n: w.steps.length })}</small>
                  <small className="plan-stats">{t(zone)}
                    {difficulty != null && <> · {decimal(difficulty, 2)} IF · {tss} TSS</>}
                  </small>
                </span>{active && <Check />}
              </button>
              {!w.zone && <button className="icon-btn" aria-label={t('Remove ') + name} onClick={() => {
                if (window.confirm(t('Delete this workout?')) && store(saved.filter(p => p.id !== w.id)) && active) ws.clear();
              }}><Trash2 /></button>}
            </div>;
          })}
        </div>
        <small>{t('Difficulty uses intensity factor (IF). TSS estimates the planned training load.')}</small>
      </>}
    {(err || ws.importError) && <p role="alert" className="warning">{t(err || ws.importError || '')}</p>}
    <SoundSettings />
  </div>;
});
