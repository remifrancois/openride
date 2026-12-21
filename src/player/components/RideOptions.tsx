import { segmentTitle, workoutTitle } from '@/app/display-names';
import { useTranslation, locale } from '@/app/preferences';
import { useState } from 'react';
import { Check, Flag, Ghost, Users } from 'lucide-react';
import { Range } from '@/app/Dialog';
import { duration, lengthLabel } from '@/app/format';
import { useRideStore } from '../ride-store';
import { useGhostStore } from '../ghost-store';
import { useRaceStore, relayAvailable } from '@/multiplayer/race-store';
import { useWorkoutStore } from '@/workouts/workout-store';
import { WorkoutPicker } from '@/workouts/WorkoutPicker';
import { useRiderStore } from '@/rider/rider-store';

export const modeLabels = {
  road: 'Free ride', power: 'ERG', virtual: 'Virtual gears', resistance: 'Resistance',
};

export function TrainingPanel() {
  const t = useTranslation();
  const s = useRideStore();
  const ws = useWorkoutStore();
  const rider = useRiderStore(s => s.user.id);
  const idle = s.rideState.status === 'idle';
  const erg = s.useMock || s.trainerCaps?.erg;
  const resistance = s.trainerCaps?.resistanceRange ?? { min: 0, max: 100, increment: 1 };
  const power = s.trainerCaps?.powerRange ?? { min: 0, max: 600, increment: 5 };
  return <div className="stack">
    <h3>{t('Trainer mode')}</h3>
    <div className="pair-options">
      {(Object.keys(modeLabels) as Array<keyof typeof modeLabels>).map(mode => {
        const disabled = mode === 'road' ? false : mode === 'resistance' ? !s.trainerCaps?.resistance || s.useMock : !erg;
        const selected = !ws.workout && s.mode === mode;
        return <button className="option" key={mode} disabled={disabled || (!idle && ws.armed)} aria-pressed={selected}
          onClick={() => { if (ws.workout) ws.clear(); s.setMode(mode); }}>
          {t(modeLabels[mode])}{selected && <Check />}</button>;
      })}
    </div>
    {!ws.workout && <>
      {s.mode === 'road' && <p className="muted">{s.useMock || s.trainerCaps?.simulation
        ? t('The trainer follows the road gradient. Adjust difficulty in your rider profile.')
        : t('Ride by power. Pair a controllable trainer for automatic slope or resistance changes.')}</p>}
      {s.mode === 'power' && <Range label={t('Power target')} unit="W" min={Math.max(0, power.min)}
        max={Math.min(power.max, 1500)} step={power.increment || 1} value={s.manualPowerW} change={s.setTargetPower} />}
      {s.mode === 'virtual' && <p className="muted">{t('Use the gear buttons or arrow keys while riding. Virtual shifting requires cadence and ERG control.')}</p>}
      {s.mode === 'resistance' && <Range label={t('Resistance')} unit="" min={resistance.min} max={resistance.max}
        step={resistance.increment || 1} value={s.manualResistance} change={s.setResistance} />}
    </>}
    {idle && <WorkoutPicker key={rider} />}
    {ws.workout && <div className="split"><strong>{workoutTitle(t, ws.workout.name)} · {duration(ws.totalSec * 1000)}</strong>
      {idle && <button className="minor" onClick={ws.clear}>{t('Clear workout')}</button>}</div>}
  </div>;
}

function SegmentForm() {
  const t = useTranslation();
  const max = useRideStore(s => Math.floor(s.totalDistanceM));
  const [creating, open] = useState(false);
  const [error, fail] = useState('');
  if (!creating) return <button className="outline" onClick={() => open(true)}><Flag /> {t('Create segment')}</button>;
  return <form className="stack" onSubmit={e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    try {
      useRideStore.getState().createSegment(String(data.get('label')), Number(data.get('from')), Number(data.get('to')));
      open(false);
      fail('');
    } catch (e) { fail(e instanceof Error ? e.message : 'Could not save this segment.'); }
  }}>
    <label className="field">{t('Segment name')}<input name="label" required maxLength={60} /></label>
    <div className="field-pair">
      <label className="field">{t('Start (m)')}<input name="from" type="number" defaultValue={0} required min={0} max={max - 20} /></label>
      <label className="field">{t('Finish (m)')}<input name="to" type="number" defaultValue={Math.min(max, 500)} required min={20} max={max} /></label>
    </div>
    <p className="muted">{t('Measure from the course start, up to')} {max.toLocaleString(locale())} {t('m. Times count from your next ride.')}</p>
    {error && <p className="warning" role="alert">{t(error)}</p>}
    <div className="split">
      <button className="minor" type="button" onClick={() => { open(false); fail(''); }}>{t('Cancel')}</button>
      <button className="outline">{t('Save segment')}</button>
    </div>
  </form>;
}

export function CompetitionPanel() {
  const t = useTranslation();
  const r = useRaceStore();
  const g = useGhostStore();
  const segments = useRideStore(s => s.segments);
  const workout = useWorkoutStore(s => s.armed);
  const [room, setRoom] = useState('');
  return <div className="stack">
    <h3><Users /> {t('Race')}</h3>
    {r.inRace || r.joining ? <div className="split">
      <strong>{r.joining ? t('Joining…') : r.transportKind === 'ws' ? r.roomId : r.fieldSize + t(' local pacers')}</strong>
      <button className="minor" onClick={r.leaveRace}>{r.joining ? t('Cancel') : t('Leave race')}</button>
    </div> : workout ? <p className="muted">{t('Clear the workout to start a race.')}</p> : <>
      <p className="muted">{t('Race one lap against computer riders paced from your FTP. Stay close to draft. The race starts when you start riding.')}</p>
      <Range label={t('Local pacers')} min={1} max={99} unit="" value={r.fieldSize} change={r.setFieldSize} />
      <button className="outline" onClick={() => void r.joinRace()}><Users /> {t('Race local pacers')}</button>
      {relayAvailable && <>
        <label className="field">{t('Online room')}<input maxLength={60} placeholder={t('Default room for this course')} value={room}
          onChange={e => setRoom(e.target.value)} /></label>
        <p className="muted">{t('Joining shares your rider ID, display name, route and live riding data with the configured relay.')}</p>
        <button className="outline" onClick={() => void r.joinRace(room, true)}>{t('Join online race')}</button>
      </>}
    </>}
    {r.error && <p className="warning" role="alert">{t(r.error)}</p>}
    <h3 className="section-rule"><Ghost /> {t('Personal best')}</h3>
    {g.available ? <label className="toggle"><input type="checkbox" checked={g.active} onChange={e => g.setEnabled(e.target.checked)} />
      {t('Chase ghost ·')} {g.sourceLabel?.split(' · ').map(part => t(part)).join(' · ')}</label> :
      <p className="muted">{t('Complete this course to unlock a ghost for this power source.')}</p>}
    <h3 className="section-rule"><Flag /> {t('Timed segments')}</h3>
    {segments.map(segment => <div key={segment.id} className="split"><strong>{segmentTitle(t, segment)}</strong>
      <span className="muted">{lengthLabel(segment.startM)} – {lengthLabel(segment.endM)}</span></div>)}
    <p className="muted">{t('Every saved ride records completed segments in this browser.')}</p>
    {!workout && <SegmentForm />}
  </div>;
}
