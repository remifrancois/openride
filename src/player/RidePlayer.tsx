import { routeTitle, segmentTitle, workoutTitle } from '@/app/display-names';
import { useTranslation, translate, decimal } from '@/app/preferences';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bike, Bluetooth, ChevronDown, Download, Flag, Gauge, Minus, Pause, Play, Plus, SlidersHorizontal, Trash2, Trophy, Users, Zap } from 'lucide-react';
import { Dialog } from '@/app/Dialog';
import { duration } from '@/app/format';
import { useRideFullscreen } from './useRideFullscreen';
import { MapView } from '@/map/MapView';
import { Hud } from '@/hud/Hud';
import { DevicePanel, DemoControls } from '@/devices/DevicePanel';
import { useRiderStore } from '@/rider/rider-store';
import { useRaceStore } from '@/multiplayer/race-store';
import { FTP20_ID, isAssessment } from '@/workouts/collection';
import { rampEstimate, twentyMinuteEstimate } from '@/workouts/ramp';
import { activateSounds, useAlerts } from '@/workouts/alerts';
import { WorkoutPicker } from '@/workouts/WorkoutPicker';
import { SetupWorkflow } from './components/SetupWorkflow';
import { useWorkoutStore } from '@/workouts/workout-store';
import { downloadActivity } from '@/export';
import { SegmentsWidget, Standings } from '@/segments/SegmentsWidget';
import { listEfforts, getSegment } from '@/segments/segment-store';
import { DEMO_ROUTES } from './demo-routes';
import { useGhostStore } from './ghost-store';
import { useRideStore } from './ride-store';
import { AddRoute, RouteInfo, RoutePicker } from './components/RoutePicker';
import { ElevationProfile } from './components/ElevationProfile';
import { TrainingPanel, CompetitionPanel, modeLabels } from './components/RideOptions';

const panels = {
  routes: 'Choose a route', workouts: 'Workouts', add: 'Add route', training: 'Training', devices: 'Power & devices', race: 'Competition',
};
type Panel = keyof typeof panels;
type Open = (panel: Panel) => void;

function Setting({ icon, label, value, onClick }: { icon: ReactNode; label: string; value: string; onClick: () => void }) {
  return <button className="setting" onClick={onClick}>
    {icon}<span><small>{label}</small><strong>{value}</strong></span><ChevronDown />
  </button>;
}

function SetupDock({ open }: { open: Open }) {
  const t = useTranslation();
  const s = useRideStore();
  const r = useRaceStore();
  const ghost = useGhostStore(g => g.active);
  const meter = s.sensors.find(d => d.kind === 'power-meter' && d.status === 'connected');
  const ready = s.useMock || meter || (s.connection === 'connected' && s.trainerName);
  const pairing = Boolean(s.connectingPlugin || s.calibrating || s.connection === 'disconnecting');
  const busy = s.loadingRoute || s.planning || pairing || r.joining;
  const source = s.useMock ? t('Demo power') : meter?.name ?? s.trainerName ?? t('Pair device');
  const field = r.inRace ? r.transportKind === 'ws' ? t('Online race') : r.fieldSize + t(' pacers') : ghost ? t('PR ghost') : t('Solo');
  return <div className="ride-dock setup-dock">
    <Setting label={t('Power source')} icon={s.useMock ? <Zap /> : <Bluetooth />} value={source} onClick={() => open('devices')} />
    <Setting label={t('Training')} icon={<Gauge />} value={s.workoutName ? workoutTitle(t, s.workoutName) : t(modeLabels[s.mode])} onClick={() => open('training')} />
    <Setting label={t('Competition')} icon={<Users />} value={field} onClick={() => open('race')} />
    <button className="primary start" disabled={busy || !s.course} onClick={() => { if (ready) { activateSounds(); void s.start(); } else open('devices'); }}>
      {ready ? <Play fill="currentColor" /> : <Bluetooth />}{busy ? t('Preparing…') : !ready ? t('Pair device') : r.inRace ? t('Start race') : t('Start ride')}
    </button>
  </div>;
}

function discard() {
  if (window.confirm(translate('Discard this ride and its unsaved data?'))) useRideStore.getState().reset();
}

function Intensity() {
  const { intensity, setIntensity } = useWorkoutStore();
  const t = useTranslation();
  return <div className="inline-controls intensity">
    <button className="icon-btn" disabled={intensity <= 50} aria-label={t('Decrease intensity')}
      onClick={() => setIntensity(intensity - 5)}><Minus /></button>
    <button title={t('Reset intensity')} aria-label={t('Reset intensity')} onClick={() => setIntensity(100)}>
      <small>{t('Intensity')}</small><strong>{intensity}%</strong>
    </button>
    <button className="icon-btn" disabled={intensity >= 125} aria-label={t('Increase intensity')}
      onClick={() => setIntensity(intensity + 5)}><Plus /></button>
  </div>;
}

function LiveDock({ open }: { open: Open }) {
  const t = useTranslation();
  const s = useRideStore();
  const paused = s.rideState.status === 'paused';
  const adjustable = useWorkoutStore(w => w.armed && w.workout && !isAssessment(w.workout.id));
  return <div className="ride-dock live-dock">
    <div className="inline-controls">
      <button className="icon-btn" aria-label={t('Trainer settings')} onClick={() => open('training')}><SlidersHorizontal /></button>
      {paused && <button className="icon-btn" aria-label={t('Power and devices')} onClick={() => open('devices')}><Bluetooth /></button>}
      {paused && <button className="icon-btn danger" aria-label={t('Discard ride')} onClick={discard}><Trash2 /></button>}
    </div>
    {adjustable ? <Intensity /> : s.virtualShifting ? <div className="inline-controls">
      <button className="icon-btn" aria-label={t('Shift down')} disabled={s.virtualGear === 1} onClick={s.shiftDown}><Minus /></button>
      <strong>{t('Gear')} {s.virtualGear}</strong>
      <button className="icon-btn" aria-label={t('Shift up')} disabled={s.virtualGear === 24} onClick={s.shiftUp}><Plus /></button>
    </div> : s.useMock && !s.workoutName && s.mode === 'road' ? <DemoControls /> :
      <span className="live-source">{s.useMock ? t('Demo power') : s.sensors.find(d => d.id === s.activeSourceId)?.name ?? s.trainerName ?? t('Power meter')}</span>}
    <div className="live-actions">
      <button className="outline" disabled={!!s.connectingPlugin} onClick={paused ? s.resume : s.pause}>
        {paused ? <Play /> : <Pause />}{paused ? t('Resume') : t('Pause')}</button>
      <button className="primary" onClick={() => void s.saveActivity()}><Flag /> {t('Finish & save')}</button>
    </div>
  </div>;
}

function FtpResult() {
  const t = useTranslation();
  const activity = useRideStore(s => s.lastActivity);
  const ftp = useRideStore(s => s.ftpWatts);
  const id = useWorkoutStore(w => w.workout?.id);
  if (!activity || !id || !isAssessment(id)) return null;
  const timed = id === FTP20_ID;
  const result = timed ? twentyMinuteEstimate(activity) : rampEstimate(activity);
  if (!result) return <p className="muted">{activity.simulated
    ? t('Demo power cannot set FTP.') : timed ? t('Record the full 20-minute effort for an FTP estimate.')
      : t('Record at least one full minute after warm-up for an FTP estimate.')}</p>;
  return <div className="ftp-estimate">
    <strong>{t('Estimated FTP')} · {result.ftp} W</strong>
    <small>{timed ? t('95% of your 20-minute average') : t('75% of your best minute')} · {result.best} W</small>
    <button className="minor" disabled={ftp === result.ftp} onClick={() => useRideStore.getState().setFtp(result.ftp)}>
      {ftp === result.ftp ? t('FTP saved') : t('Set FTP to {watts} W', { watts: result.ftp })}</button>
  </div>;
}

function Results() {
  const t = useTranslation();
  const { lastActivity: a, lastSavedActivityId: saved, saving, saveError, saveWarning, saveActivity, reset } = useRideStore();
  const completed = useWorkoutStore(w => w.completed);
  if (!a) return null;
  const result = a.raceResult;
  const efforts = saved ? listEfforts().filter(e => e.activityId === a.id) : [];
  return <div className="results">
    <div className="kicker"><Bike />{a.simulated ? t('Demo ride') : t('Sensor ride')}<i />{routeTitle(t, a.routeId, a.title)}</div>
    <h2>{saving ? t('Saving ride…') : saved ? t('Ride saved') : t('Ride awaiting save')}</h2>
    {a.workoutName && <p>{workoutTitle(t, a.workoutName)} · {completed ? t('Complete') : t('Stopped early')}</p>}
    <FtpResult />
    {result && <p className="lime"><Trophy /> {t('Place')} {result.place} {t('of')} {result.batchSize} · {result.kind === 'local' ? t('Local pacers') : t('Online race')}</p>}
    <div className="result-stats">
      <span>{t('Distance')}<strong>{decimal(a.summary.distanceKm, 2)} km</strong></span>
      <span>{t('Moving')}<strong>{duration(a.summary.movingTimeMs)}</strong></span>
      <span>{t('Avg power')}<strong>{Math.round(a.summary.avgPowerW)} W</strong></span>
      <span>{t('Climbed')}<strong>{Math.round(a.summary.elevationGainM)} m</strong></span>
    </div>
    {efforts.map(e => <div key={e.id} className="split">
      <span>{segmentTitle(t, getSegment(e.segmentId))}{e.lap && e.lap > 1 ? t(' · Lap ') + e.lap : ''}</span>
      <strong>{duration(e.timeMs, true)}</strong>
    </div>)}
    {(saveError || saveWarning) && <p className="warning" role="alert">{t(saveError ?? saveWarning ?? '')}</p>}
    <div className="inline-controls"><Download size={17} />{(['gpx', 'tcx', 'fit'] as const).map(f =>
      <button className="minor" key={f} onClick={() => downloadActivity(a, f)}>{f.toUpperCase()}</button>)}</div>
    {!saving && <div className="result-actions">{saved ? <>
      <Link className="outline" to={'/activities/' + saved}>{t('View activity')}</Link>
      <button className="primary" onClick={reset}>{t('New ride')}</button>
    </> : <>
      <button className="outline" onClick={discard}>{t('Discard')}</button>
      <button className="primary" onClick={() => void saveActivity()}>{t('Retry save')}</button>
    </>}</div>}
  </div>;
}

export function RidePlayer() {
  const t = useTranslation();
  const { root, immersive, toggle } = useRideFullscreen();
  const [panel, show] = useState<Panel | null>(null);
  const close = () => show(null);
  const { rideState, course, routeId, useMock, totalDistanceM, lastActivity, loadingRoute,
    routeError, routeNotice, saveWarning, saveError, deviceMessage, calibrating, calibrationMessage } = useRideStore();
  const raceError = useRaceStore(r => r.error);
  const riderId = useRiderStore(r => r.user.id);
  useEffect(() => { useAlerts.getState().load(riderId); }, [riderId]);
  const idle = rideState.status === 'idle';
  const paused = rideState.status === 'paused';
  useEffect(() => {
    const s = useRideStore.getState();
    if (!s.course && !s.loadingRoute && !s.planning) void s.loadRoute(DEMO_ROUTES[0]);
  }, []);
  useEffect(() => {
    if (idle && !loadingRoute) void useGhostStore.getState().checkAvailability(routeId ?? undefined);
  }, [routeId, idle, loadingRoute, useMock, totalDistanceM, riderId]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') ||
          (e.target instanceof Element && e.target.closest('input,button,select,textarea,a,[contenteditable]'))) return;
      const s = useRideStore.getState();
      if (s.lastActivity || s.rideState.status === 'idle') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (s.rideState.status === 'riding') s.pause();
        else s.resume();
      } else if (s.virtualShifting && e.key === 'ArrowUp') s.shiftUp();
      else if (s.virtualShifting && e.key === 'ArrowDown') s.shiftDown();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => { if (lastActivity) show(null); }, [lastActivity]);
  const notice = saveError ?? saveWarning ?? (calibrating ? calibrationMessage : deviceMessage) ??
    routeError ?? raceError ?? (idle ? routeNotice : null);
  return <div ref={root} className={'ride-layout' + (idle ? '' : ' live') + (immersive ? ' immersive' : '')}>
    {idle && <SetupWorkflow open={show} />}
    <div className="ride-stage" {...(lastActivity && { inert: '' })}>
      {!idle && <Hud immersive={immersive} />}
      <div className="map-zone">
        <MapView immersive={immersive} toggle={toggle} />
        {idle ? <RouteInfo open={() => show('routes')} /> :
          <div className="race-info">
            <div className="riding-name"><i className={'signal' + (paused ? ' stopped' : '')} />
              {paused ? t('Paused · ') : ''}{routeTitle(t, course?.id, course?.name ?? '')}</div>
            <SegmentsWidget /><Standings />
          </div>}
        {notice && !lastActivity && <div role="status" className="map-alert">{t(notice)}</div>}
      </div>
      <ElevationProfile />
      {idle ? <SetupDock open={show} /> : !lastActivity && <LiveDock open={show} />}
    </div>
    {lastActivity && <div className="finish-layer"><Results />
      {immersive && <button className="outline exit-ride" onClick={toggle}>{t('Exit fullscreen')}</button>}</div>}
    {panel && !lastActivity && <Dialog title={t(panels[panel])} close={close}>
      {panel === 'routes' && <RoutePicker add={() => show('add')} close={close} />}
      {panel === 'add' && <AddRoute close={close} />}
      {panel === 'devices' && <DevicePanel showPairing setup />}
      {panel === 'workouts' && <WorkoutPicker key={riderId} />}
      {panel === 'training' && <TrainingPanel />}
      {panel === 'race' && <CompetitionPanel />}
      {panel !== 'routes' && panel !== 'add' && <button className="primary done" onClick={close}>{t('Done')}</button>}
    </Dialog>}
  </div>;
}
