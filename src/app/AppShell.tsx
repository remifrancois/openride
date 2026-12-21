import { riderName } from '@/app/display-names';
import { useTranslation } from '@/app/preferences';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bike, ChevronDown, Flag, History, MapPinned, Radio, Terminal, UserRound } from 'lucide-react';
import { useRiderStore } from '@/rider/rider-store';
import { useRideStore } from '@/player/ride-store';
import { DEMO_ROUTES } from '@/player/demo-routes';
import { useRaceStore } from '@/multiplayer/race-store';
import { useWorkoutStore } from '@/workouts/workout-store';
import { debug } from '@/debug/logger';
import { HeaderControls } from './HeaderControls';
import { DebugConsole } from '@/debug/DebugConsole';
import { Dialog, Range } from './Dialog';

const links = [
  { to: '/', label: 'Ride', icon: Bike },
  { to: '/itinerary', label: 'Plan', icon: MapPinned },
  { to: '/activities', label: 'Activities', icon: History },
  { to: '/segments', label: 'Segments', icon: Flag },
  { to: '/devices', label: 'Devices', icon: Radio },
];

function RiderSettings({ close, toggle, logging }: { close: () => void; toggle: () => void; logging: boolean }) {
  const t = useTranslation();
  const user = useRiderStore(s => s.user);
  const defaultName = riderName(t, user.name);
  const [name, rename] = useState(defaultName);
  const [values, update] = useState(useRideStore.getState().rider);
  const [ftp, setFtp] = useState(useRideStore.getState().ftpWatts);
  const active = useRideStore(s => s.rideState.status !== 'idle');
  const blocked = useRideStore(s => s.planning || s.loadingRoute || !!s.connectingPlugin || s.calibrating);
  const riders = useRiderStore(s => s.riders);
  const [choice, choose] = useState(user.id);
  const [newName, enterName] = useState('');
  const [error, fail] = useState('');
  const switching = choice !== user.id;
  function switchProfile() {
    try {
      useRiderStore.getState().select(choice ? { id: choice } : { name: newName });
      useRaceStore.getState().leaveRace();
      useWorkoutStore.getState().clear();
      const ride = useRideStore.getState();
      ride.setMode('road');
      ride.setDemoPower(null);
      ride.init();
      void ride.loadRoute(ride.course?.source === 'demo' ? ride.course : DEMO_ROUTES[0]);
      close();
    } catch (e) { fail(e instanceof Error ? e.message : 'Could not change rider.'); }
  }
  return <Dialog title={t('Rider profile')} close={close}>
    <form className="stack" onSubmit={e => {
      e.preventDefault();
      if (switching) {
        if (!active && !blocked) switchProfile();
        return;
      }
      if (name.trim() !== defaultName) useRiderStore.getState().setName(name);
      useRideStore.getState().setRider(values);
      useRideStore.getState().setFtp(ftp);
      close();
    }}>
      {!active && <label className="field">{t('Local rider')}
        <select value={choice} disabled={blocked} onChange={e => { choose(e.target.value); fail(''); }}>
          {riders.map(r => <option key={r.id} value={r.id}>{riderName(t, r.name)}</option>)}
          <option value="">{t('+ Add a rider')}</option>
        </select>
      </label>}
      {switching ? <>
        {!choice && <label className="field">{t('New rider name')}<input value={newName} required maxLength={40}
          onChange={e => enterName(e.target.value)} /></label>}
        <p className="muted">{t('Riders on this browser share segment times. Each has their own settings, routes and rides. Switching clears the current workout and race selection.')}</p>
        {error && <p className="warning" role="alert">{t(error)}</p>}
        <button className="primary" disabled={active || blocked || (!choice && !newName.trim())}>{choice ? t('Switch rider') : t('Create rider')}</button>
      </> : <>
      <label className="field">{t('Display name')}<input value={name} onChange={e => rename(e.target.value)} maxLength={40} required /></label>
      <fieldset disabled={active} className="stack">
        <div className="field-pair">
          <label className="field">{t('Rider weight (kg)')}<input type="number" step="0.1" min="25" max="250" required
            value={values.riderWeightKg || ''} onChange={e => update({ ...values, riderWeightKg: e.target.valueAsNumber })} /></label>
          <label className="field">{t('Bike weight (kg)')}<input type="number" step="0.1" min="3" max="50" required
            value={values.bikeWeightKg || ''} onChange={e => update({ ...values, bikeWeightKg: e.target.valueAsNumber })} /></label>
        </div>
        <label className="field">{t('Functional threshold power (W)')}<input type="number" min="50" max="650" required value={ftp || ''}
          onChange={e => setFtp(e.target.valueAsNumber)} /></label>
      </fieldset>
      <Range label={t('Trainer difficulty')} min={0} max={100} unit="%" value={values.trainerDifficultyPercent}
        change={n => update({ ...values, trainerDifficultyPercent: n })} />
      <p className="muted">{t('Scales the gradient you feel on a smart trainer. Road speed still uses the full slope.')}</p>
      <button className="primary" disabled={!name.trim()}>{t('Save profile')}</button>
      <div className="split"><span className="muted">{t('Saved in this browser')}</span>
        <button type="button" className="minor" aria-pressed={logging} onClick={toggle}><Terminal /> {t('Debug')} {logging ? t('on') : t('off')}</button>
      </div>
      </>}
    </form>
  </Dialog>;
}

export function AppShell() {
  const t = useTranslation();
  const user = useRiderStore(s => s.user);
  const [debugOn, setDebugOn] = useState(debug.enabled);
  const [settings, open] = useState(false);
  const { pathname } = useLocation();
  const status = useRideStore(s => s.lastActivity ? 'finished' : s.rideState.status);
  function toggle() {
    debug.setEnabled(!debugOn);
    setDebugOn(!debugOn);
  }
  useEffect(() => { useRideStore.getState().init(); }, []);
  useEffect(() => {
    if (pathname !== '/' && status === 'riding') useRideStore.getState().pause();
  }, [pathname, status]);
  useEffect(() => {
    function pause() { useRideStore.getState().pause(); }
    function warn(e: BeforeUnloadEvent) {
      const current = useRideStore.getState();
      if (current.rideState.status !== 'idle' && current.recordedSamples > 1 && !current.lastSavedActivityId) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', pause);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', pause);
    };
  }, []);
  return <div className="application">
    <header className="appbar">
      <NavLink to="/" className="brand" aria-label="OpenRide"><img src="/favicon.svg" alt="" width="32" height="28" />OpenRide</NavLink>
      <nav aria-label={t('Main')}>{links.map(({ to, label, icon: Icon }) =>
        <NavLink key={to} to={to} end={to === '/'}><Icon />{t(label)}
          {to === '/' && status === 'paused' && <i className="signal" />}</NavLink>)}</nav>
      <div className="appbar-end">
        <HeaderControls />
        <button className="identity" aria-label={t('Rider profile')} onClick={() => open(true)}>
          <span className="avatar">{user.name === 'Rider' ? <UserRound /> : user.name.charAt(0).toUpperCase()}</span>
          <span>{riderName(t, user.name)}</span><ChevronDown />
        </button>
      </div>
    </header>
    <main><Outlet /></main>
    {settings && <RiderSettings close={() => open(false)} toggle={toggle} logging={debugOn} />}
    {debugOn && <DebugConsole onClose={toggle} />}
  </div>;
}
