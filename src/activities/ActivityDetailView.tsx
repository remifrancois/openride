/**
 * ActivityDetailView (/activities/:id) — full ride breakdown: summary metrics,
 * dependency-free SVG telemetry charts (power, speed, elevation) and a route
 * trace rendered from the recorded coordinates.
 */

import { routeTitle, segmentTitle, workoutTitle } from '@/app/display-names';
import { useTranslation, decimal, locale } from '@/app/preferences';
import { useEffect, useState } from 'react';
import { duration } from '@/app/format';
import { useParams, Link } from 'react-router-dom';
import { useRiderStore } from '@/rider/rider-store';
import { getRepository } from '@/models/repository';
import { TelemetryAnalysis } from './TelemetryAnalysis';
import { RouteTrace } from './RouteTrace';
import { listEfforts, getSegment } from '@/segments/segment-store';
import { downloadActivity } from '@/export';
import type { Activity } from '@/models/types';

const POWER_ZONE_LABELS = ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2', 'Z6 Anaerobic', 'Z7 Neuro'];
const POWER_ZONE_COLORS = ['#6b7f88', '#3f8fa3', '#1f7a4d', '#a8a000', '#c07a00', '#b23a48', '#8a1f6b'];
const HR_ZONE_LABELS = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const HR_ZONE_COLORS = ['#6b7f88', '#3f8fa3', '#1f7a4d', '#c07a00', '#b23a48'];

function fmtZoneTime(sec: number): string {
  const m = Math.floor(Math.round(sec) / 60);
  const s = Math.round(sec) % 60;
  return m > 0 ? `${m}m${s.toString().padStart(2, '0')}` : `${s}s`;
}

function ZoneBars({
  title,
  seconds,
  labels,
  palette,
}: {
  title: string;
  seconds: number[];
  labels: string[];
  palette: string[];
}) {
  const t = useTranslation();
  const total = seconds.reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <div className="mb-2 font-mono text-xs uppercase tracking-wider text-white/60">{title}</div>
      <div className="space-y-1.5">
        {seconds.map((sec, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-24 shrink-0 truncate font-mono text-[11px] text-white/55">{t(labels[i])}</span>
            <div className="h-3 flex-1 overflow-hidden rounded-sm bg-white/10">
              <div
                className="h-full"
                style={{ width: `${(sec / total) * 100}%`, background: palette[i] }}
              />
            </div>
            <span className="w-14 shrink-0 text-right font-mono text-[11px] tabular text-white/60">
              {fmtZoneTime(sec)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function fmtDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function Stat({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div className="rounded-sm border border-white/10 bg-white/[0.03] px-4 py-3">
      <div className="font-mono text-[10px] uppercase tracking-widest text-white/45">{label}</div>
      <div className="mt-1 font-display text-2xl font-bold text-white tabular">
        {value}
        {unit && <span className="ml-1 text-sm font-medium text-white/50">{unit}</span>}
      </div>
    </div>
  );
}

export function ActivityDetailView() {
  const t = useTranslation();
  const { id } = useParams<{ id: string }>();
  const user = useRiderStore((s) => s.user);

  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (!user || !id) {
      setActivity(null);
      setLoading(false);
      return;
    }
    void getRepository(user.id)
      .getActivity(id)
      .then((a) => {
        if (!cancelled) {
          setActivity(a);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, id]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <span className="font-mono text-sm text-white/50">{t('Loading activity…')}</span>
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-white/60">{t('Activity not found.')}</p>
          <Link to="/activities" className="mt-2 inline-block font-mono text-sm text-accent hover:underline">
            {t('← Back to activities')}
          </Link>
        </div>
      </div>
    );
  }

  const s = activity.summary;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8">
        <Link to="/activities" className="font-mono text-xs text-white/50 hover:text-white">
          {t('← Activities')}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold text-white">{routeTitle(t, activity.routeId, activity.title)}</h1>
          <span className="rounded-sm bg-white/10 px-2 py-0.5 font-mono text-[10px] uppercase text-white/50">
            {activity.simulated ? t('Demo · ') : ''}{activity.workoutName ? workoutTitle(t, activity.workoutName) : t(activity.mode)}
            {activity.raceResult && ' · ' + (activity.raceResult.kind === 'local' ? t('Pacers') : t('Online')) +
              t(' · Place ') + activity.raceResult.place + t(' of ') + activity.raceResult.batchSize}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            {(['fit', 'gpx', 'tcx'] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() => downloadActivity(activity, fmt)}
                title={t('Download as .{format}', { format: fmt })}
                className="rounded-sm border border-white/15 px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-white/70 hover:bg-white/10 hover:text-white"
              >
                {fmt}
              </button>
            ))}
          </span>
        </div>
        <p className="mt-1 font-mono text-xs text-white/45">
          {new Date(activity.startedAt).toLocaleString(locale())} · {activity.samples.length} {t('samples ·')}{' '}
          {activity.deviceIds.join(', ')}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('Distance')} value={decimal(s.distanceKm, 2)} unit="km" />
          <Stat label={t('Duration')} value={fmtDuration(s.durationMs)} />
          <Stat label={t('Avg power')} value={s.avgPowerW} unit="W" />
          <Stat label={t('Norm. power')} value={s.normalizedPowerW} unit="W" />
          <Stat label={t('Max power')} value={s.maxPowerW} unit="W" />
          <Stat label={t('Avg speed')} value={decimal(s.avgSpeedKmh, 1)} unit="km/h" />
          <Stat label={t('Max speed')} value={decimal(s.maxSpeedKmh, 1)} unit="km/h" />
          <Stat label={t('Elev gain')} value={s.elevationGainM} unit="m" />
          {s.avgCadenceRpm != null && <Stat label={t('Avg cadence')} value={s.avgCadenceRpm} unit={t('rpm')} />}
          {s.maxCadenceRpm != null && <Stat label={t('Max cadence')} value={s.maxCadenceRpm} unit={t('rpm')} />}
          {s.avgHeartRateBpm != null && <Stat label={t('Avg HR')} value={s.avgHeartRateBpm} unit="bpm" />}
          {s.maxHeartRateBpm != null && <Stat label={t('Max HR')} value={s.maxHeartRateBpm} unit="bpm" />}
          <Stat label={t('Energy')} value={s.energyKJ} unit="kJ" />
          <Stat label={t('Calories')} value={Math.round(s.caloriesKcal)} unit="kcal" />
          {s.avgWattsPerKg != null && <Stat label={t('Avg W/kg')} value={decimal(s.avgWattsPerKg, 2)} />}
          {s.variabilityIndex != null && <Stat label={t('Variability')} value={decimal(s.variabilityIndex, 2)} />}
          {s.efficiencyFactor != null && <Stat label={t('Efficiency')} value={decimal(s.efficiencyFactor, 2)} />}
          {s.workAboveFtpKJ != null && <Stat label={t('Work >FTP')} value={s.workAboveFtpKJ} unit="kJ" />}
          <Stat label={t('Avg grade')} value={decimal(s.avgGradePercent, 1)} unit="%" />
          <Stat label={t('Elev range')} value={`${s.minElevationM}–${s.maxElevationM}`} unit="m" />
          {s.tss != null && <Stat label="TSS" value={s.tss} />}
          {s.intensityFactor != null && <Stat label="IF" value={decimal(s.intensityFactor, 2)} />}
        </div>

        <TelemetryAnalysis key={activity.id} samples={activity.samples} ftp={activity.ftpWatts} />

        {(s.powerZonesSec || s.hrZonesSec) && (
          <section className="mt-8">
            <h2 className="mb-3 font-display text-lg font-semibold text-white">{t('Zones')}</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              {s.powerZonesSec && (
                <ZoneBars title={t('Power zones')} seconds={s.powerZonesSec} labels={POWER_ZONE_LABELS} palette={POWER_ZONE_COLORS} />
              )}
              {s.hrZonesSec && (
                <ZoneBars title={t('Heart-rate zones')} seconds={s.hrZonesSec} labels={HR_ZONE_LABELS} palette={HR_ZONE_COLORS} />
              )}
            </div>
          </section>
        )}

        {s.splits && s.splits.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 font-display text-lg font-semibold text-white">{t('Per-km splits')}</h2>
            <div className="overflow-x-auto rounded-sm border border-white/10">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-white/[0.04] text-left font-mono text-[11px] uppercase tracking-wider text-white/55">
                    <th className="px-3 py-2">Km</th>
                    <th className="px-2 py-2 text-right">{t('Time')}</th>
                    <th className="px-2 py-2 text-right">{t('Avg W')}</th>
                    <th className="px-2 py-2 text-right">{t('Avg km/h')}</th>
                    <th className="px-2 py-2 text-right">{t('Elev ↑')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.splits.map((sp) => (
                    <tr key={sp.km} className="border-t border-white/5">
                      <td className="px-3 py-1.5 font-mono text-white/80">{sp.km}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular text-white/80">{fmtDuration(sp.timeMs)}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular text-white/80">{sp.avgPowerW}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular text-white/80">{decimal(sp.avgSpeedKmh, 1)}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular text-white/80">{sp.elevationGainM} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-white">{t('Route')}</h2>
          <RouteTrace coords={activity.routeCoords} />
        </section>

        {(() => {
          const efforts = listEfforts().filter((e) => e.activityId === activity.id);
          if (efforts.length === 0) return null;
          return (
            <section className="mt-8">
              <h2 className="mb-3 font-display text-lg font-semibold text-white">{t('Segments')}</h2>
              <div className="grid gap-2">
                {efforts.map((e) => {
                  const seg = getSegment(e.segmentId);
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between rounded-sm border border-white/10 bg-white/[0.03] px-3 py-2"
                    >
                      <span className="text-sm text-white">{seg ? segmentTitle(t, seg) : e.segmentId}{e.lap && e.lap > 1 ? t(' · Lap ') + e.lap : ''}</span>
                      <span className="flex items-center gap-3 font-mono text-xs tabular text-white/70">
                        <span>{e.avgPowerW}W</span>
                        <span>{e.avgSpeedKmh} km/h</span>
                        <span className="text-white">{duration(e.timeMs, true)}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

      </div>
    </div>
  );
}
