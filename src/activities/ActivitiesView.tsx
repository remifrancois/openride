/**
 * ActivitiesView (/activities) — the rider's saved ride history (Strava-like).
 * Reads the localStorage-backed repository for the signed-in user.
 */

import { routeTitle, riderName, workoutTitle } from '@/app/display-names';
import { useTranslation, decimal, locale } from '@/app/preferences';
import { useMemo, useState, useEffect } from 'react';
import { ArrowUpRight, Eye, Trash2 } from 'lucide-react';
import { Dialog } from '@/app/Dialog';
import { RouteTrace } from './RouteTrace';
import { Link } from 'react-router-dom';
import { useRideStore } from '@/player/ride-store';
import { useRiderStore } from '@/rider/rider-store';
import { getRepository } from '@/models/repository';
import { refreshBadges, type SharedProfile } from '@/models/badges';
import type { Activity, ActivityIndexEntry } from '@/models/types';

function fmtDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(locale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

function ActivityPreview({ id, close }: { id: string; close: () => void }) {
  const t = useTranslation();
  const user = useRiderStore(s => s.user.id);
  const [activity, show] = useState<Activity | null>();
  useEffect(() => {
    let current = true;
    void getRepository(user).getActivity(id)
      .then(ride => { if (current) show(ride); })
      .catch(() => { if (current) show(null); });
    return () => { current = false; };
  }, [id, user]);

  return <Dialog title={t('Activity preview')} close={close}>
    {activity === undefined ? <p role="status">{t('Loading activity…')}</p> : !activity
      ? <p className="warning">{t('Activity not found.')}</p>
      : <div className="stack">
        <div><h3 className="text-xl break-all">{routeTitle(t, activity.routeId, activity.title)}</h3>
          <small>{fmtDate(activity.startedAt)} · {activity.simulated ? t('Demo ride') : t('Sensor ride')}</small></div>
        <RouteTrace coords={activity.routeCoords} />
        <dl className="preview-stats">
          <div><dt>{t('Distance')}</dt><dd>{decimal(activity.summary.distanceKm, 2)} km</dd></div>
          <div><dt>{t('Duration')}</dt><dd>{fmtDuration(activity.summary.durationMs)}</dd></div>
          <div><dt>{t('Elev gain')}</dt><dd>{activity.summary.elevationGainM} m</dd></div>
          <div><dt>{t('Avg power')}</dt><dd>{activity.summary.avgPowerW} W</dd></div>
        </dl>
        <Link className="primary" to={'/activities/' + id}>{t('View activity')} <ArrowUpRight /></Link>
      </div>}
  </Dialog>;
}

export function ActivitiesView() {
  const t = useTranslation();
  const user = useRiderStore((s) => s.user);
  const [preview, open] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, showError] = useState('');
  const saved = useRideStore(s => s.lastSavedActivityId);

  const activities: ActivityIndexEntry[] = useMemo(() => {
    if (!user) return [];
    return getRepository(user.id).listActivities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, refresh, saved]);

  const [profile, setProfile] = useState<SharedProfile | null>(null);
  useEffect(() => {
    if (user) setProfile(refreshBadges(user.id, user.name));
  }, [user, refresh, saved]);

  function remove(id: string) {
    if (!user || !window.confirm(t('Delete this ride and all its segment times?'))) return;
    showError('');
    void getRepository(user.id).deleteActivity(id).then(() => {
      if (id === useRideStore.getState().lastSavedActivityId) useRideStore.getState().reset();
      setRefresh(n => n + 1);
    }).catch(e => showError(e instanceof Error ? e.message : 'Could not delete the ride.'));
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        {preview && <ActivityPreview id={preview} close={() => open(null)} />}
        <h1 className="page-title">{t('Activities')}</h1>
        {error && <p className="warning" role="alert">{t(error)}</p>}
        <p className="mt-2 text-white/60">
          {t(activities.length === 1 ? '{count} saved ride for {name}.' : '{count} saved rides for {name}.',
            { count: activities.length, name: riderName(t, user.name) })}
        </p>

        {profile && (profile.badges.length > 0 || profile.stats.totalRides > 0) && (
          <section className="mt-6 rounded-md border border-white/10 bg-white/[0.03] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-white">{t('Achievements')}</h2>
              <div className="flex flex-wrap gap-4 font-mono text-[11px] text-white/55">
                <span>{profile.stats.totalDistanceKm.toFixed(0)} km</span>
                <span>↑ {profile.stats.totalElevationM} m</span>
                <span>{profile.stats.totalEnergyKJ} kJ</span>
                {profile.stats.koms > 0 && <span className="text-white">👑 {profile.stats.koms}</span>}
                {profile.stats.raceWins > 0 && <span className="text-white">🥇 {profile.stats.raceWins}</span>}
              </div>
            </div>
            {profile.badges.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {profile.badges.map((b) => (
                  <span
                    key={b.id}
                    title={t(b.description)}
                    className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/30 px-3 py-1 text-sm text-white"
                  >
                    <span>{b.icon}</span>
                    <span className="text-xs">{t(b.name)}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-white/45">{t('Ride to start earning badges.')}</p>
            )}
            <p className="mt-3 font-mono text-[10px] text-white/35">
              {t('Achievements count sensor rides saved in this browser.')}
            </p>
          </section>
        )}

        {activities.length === 0 ? (
          <div className="mt-8 rounded-md border border-dashed border-white/15 p-10 text-center">
            <p className="text-white/60">{t('No activities yet.')}</p>
            <Link
              to="/"
              className="mt-3 primary"
            >
              {t('Start a ride →')}
            </Link>
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-sm border border-white/10">
            <table className="activity-list w-full border-collapse text-sm">
              <thead>
                <tr className="bg-white/[0.04] text-left font-mono text-[11px] uppercase tracking-wider text-white/55">
                  <th className="px-3 py-2">{t('Title')}</th>
                  <th className="px-3 py-2">{t('Date')}</th>
                  <th className="px-2 py-2 text-right">{t('Distance')}</th>
                  <th className="px-2 py-2 text-right">{t('Time')}</th>
                  <th className="px-2 py-2 text-right">{t('Elev')}</th>
                  <th className="px-2 py-2 text-right">{t('Avg W')}</th>
                  <th className="px-2 py-2"><span className="sr-only">{t('Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {activities.map((a) => (
                  <tr key={a.id} className="border-t border-white/5 hover:bg-white/5">
                    <td className="px-3 py-2">
                      <Link to={`/activities/${a.id}`} className="font-medium text-white hover:text-accent">
                        {routeTitle(t, a.routeId, a.title)}
                      </Link>
                      <span className="ml-2 rounded-sm bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-white/50">
                        {a.simulated ? t('Demo · ') : ''}{a.raceResult ? t('Race · ') + a.raceResult.place + '/' + a.raceResult.batchSize : a.workoutName ? workoutTitle(t, a.workoutName) : t(a.mode)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-white/60">{fmtDate(a.startedAt)}</td>
                    <td className="px-2 py-2 text-right font-mono tabular text-white/80">
                      {decimal(a.distanceKm, 2)} km
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular text-white/80">
                      {fmtDuration(a.durationMs)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular text-white/80">
                      {a.elevationGainM} m
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular text-white/80">{a.avgPowerW}</td>
                    <td className="px-2 py-2">
                      <div className="inline-controls justify-end">
                        <button className="minor lime" aria-haspopup="dialog"
                          aria-label={t('Preview {ride}', { ride: routeTitle(t, a.routeId, a.title) })}
                          onClick={() => open(a.id)}><Eye /> {t('Preview')}</button>
                        <button className="icon-btn delete-ride" title={t('delete')}
                          aria-label={t('Delete ') + routeTitle(t, a.routeId, a.title)} onClick={() => remove(a.id)}>
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
