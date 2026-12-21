import { useRideAlerts } from '@/workouts/alerts';
import { useTranslation, decimal } from '@/app/preferences';
import { terrainAt, useRideStore } from '@/player/ride-store';
import { useWorkoutStore } from '@/workouts/workout-store';
import { useGhostStore } from '@/player/ghost-store';
import { duration } from '@/app/format';
import { totalRideDistance } from '@/ride-engine/types';

function Metric({ label, value, unit, sub, color }: {
  label: string; value: string | number; unit?: string; sub?: string; color?: string;
}) {
  return <div className="metric">
    <span>{label}</span>
    <div><strong style={{ color }}>{value}</strong>{unit && <span>{unit}</span>}</div>
    {sub && <small>{sub}</small>}
  </div>;
}

export function Hud({ immersive = false }: { immersive?: boolean }) {
  const { alarm, remaining, limit } = useRideAlerts();
  const t = useTranslation();
  const { rideState: s, ftpWatts, rider, appliedLoad: load, totalDistanceM: total, routeLoop, virtualGear, virtualShifting } = useRideStore();
  const ws = useWorkoutStore();
  const ghost = useGhostStore();
  const gap = ghost.gapSeconds;
  const grade = s.gradePercent;
  const wkg = rider.riderWeightKg > 0 ? s.powerW / rider.riderWeightKg : 0;
  return <div className="hud">
    {immersive ? <div className="flight">
      <div>
        <Metric label={t('Elapsed')} value={duration(s.elapsedMs)} sub={t('lap ') + (s.laps + 1)} />
        <Metric label={t('Cadence')} value={s.cadenceRpm != null ? Math.round(s.cadenceRpm) : '—'} unit={t('rpm')} />
        <Metric label={t('Heart rate')} value={s.heartRateBpm ?? '—'} unit="bpm" color={s.heartRateBpm ? 'var(--heart)' : undefined} />
      </div>
      <div className="flight-power">
        <Metric label={t('Power')} value={Math.round(s.powerW)} unit="W"
          color={s.powerW > ftpWatts ? 'var(--climb)' : 'var(--descent)'}
          sub={decimal(wkg) + ' W/kg · ' + t('Avg power') + ' ' + Math.round(s.avgPowerW) + ' W'} />
      </div>
      <div>
        <Metric label={t('Speed')} value={decimal(s.speedKmh)} unit="km/h" />
        <Metric label={t('Distance')} value={decimal(totalRideDistance(s, total) / 1000, 2)} unit="km" />
        <Metric label={t('Grade')} value={(grade > 0 ? '+' : '') + decimal(grade)} unit="%"
          sub={t('Altitude') + ' ' + Math.round(terrainAt(s.distanceM).elevationM) + ' m'}
          color={grade > 3 ? 'var(--climb)' : grade < -1 ? 'var(--descent)' : 'var(--lime)'} />
      </div>
    </div> : <div className="metrics">
      <Metric label={t('Power')} value={Math.round(s.powerW)} unit="W" sub={decimal(wkg) + ' W/kg'} color="var(--lime)" />
      <Metric label={t('Avg power')} value={Math.round(s.avgPowerW)} unit="W" />
      <Metric label={t('Speed')} value={decimal(s.speedKmh)} unit="km/h" />
      <Metric label={t('Cadence')} value={s.cadenceRpm != null ? Math.round(s.cadenceRpm) : '—'} unit={t('rpm')} />
      <Metric label={t('Heart rate')} value={s.heartRateBpm ?? '—'} unit="bpm" color={s.heartRateBpm ? 'var(--heart)' : undefined} />
      <Metric label={t('Grade')} value={decimal(grade)} unit="%" color={grade > 3 ? 'var(--climb)' : grade < -1 ? 'var(--descent)' : undefined}
        sub={load?.kind === 'sim' ? t('trainer ') + decimal(load.value) + '%' : undefined} />
      <Metric label={t('Distance')} value={decimal(totalRideDistance(s, total) / 1000, 2)} unit="km" sub={routeLoop ? t('lap ') + (s.laps + 1) : undefined} />
      <Metric label={t('Moving')} value={duration(s.movingTimeMs)} sub={t('elapsed ') + duration(s.elapsedMs)} />
    </div>}
    <div className="live-strip">
      {alarm && <strong role="alert" className="hr-warning">{t('Heart rate above {bpm} bpm', { bpm: limit! })}</strong>}
      {remaining > 0 && <strong className="countdown-cue" role="status">{remaining}</strong>}
      {ws.armed && <><strong>{ws.targetW == null ? t('Free ride') : ws.targetW + ' W'}</strong>
        <span>{ws.stepLabel && t(ws.stepLabel)}</span><span>{duration(ws.stepRemainingSec * 1000)} {t('left')}</span></>}
      {virtualShifting && <span>{t('Gear')} {virtualGear} / 24</span>}
      {load && load.kind !== 'sim' && <span>{load.kind === 'erg' ? 'ERG ' + load.value + ' W' : t('Resistance ') + load.value}</span>}
      {ghost.active && gap != null && <span>{duration(Math.abs(gap) * 1000)} {gap >= 0 ? t('ahead of ghost') : t('behind ghost')}</span>}
      {s.autoPaused && <strong role="status">{t('Auto-paused · Pedal to resume')}</strong>}
    </div>
  </div>;
}
