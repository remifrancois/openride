import { useState } from 'react';
import { useTranslation } from '@/app/preferences';
import { routeTitle, workoutTitle } from '@/app/display-names';
import { DevicePanel } from '@/devices/DevicePanel';
import { useRiderStore } from '@/rider/rider-store';
import { WorkoutPicker } from '@/workouts/WorkoutPicker';
import { useRideStore } from '../ride-store';
import { RoutePicker } from './RoutePicker';

const steps = [
  { id: 'devices', title: 'Devices' }, { id: 'routes', title: 'Road' }, { id: 'workouts', title: 'Workout' },
] as const;
type Step = typeof steps[number]['id'];

export function SetupWorkflow({ open }: { open: (panel: Step | 'add') => void }) {
  const t = useTranslation();
  const [active, select] = useState<Step>('routes');
  const rider = useRiderStore(s => s.user.id);
  const s = useRideStore();
  const connected = s.connection === 'connected' && !s.useMock ? s.trainerName : undefined;
  const sensor = s.sensors.find(d => d.status === 'connected');
  const summary = {
    devices: s.connectingPlugin ? t('Pairing…') : connected ?? sensor?.name ?? t('Nothing connected yet'),
    routes: s.loadingRoute ? t('Preparing…') : routeTitle(t, s.routeId ?? undefined, s.routeName ?? t('Choose a route')),
    workouts: s.workoutName ? workoutTitle(t, s.workoutName) : t('Free ride · optional'),
  };
  return <aside className="explorer" aria-label={t('Ride setup')}>
    <div className="ride-steps">
      {steps.map(({ id, title }, i) => <button key={id} title={summary[id]} aria-pressed={active === id}
        aria-label={t(title) + ' · ' + summary[id]} onClick={() => {
          select(id);
          if (window.matchMedia?.('(max-width: 800px), (max-height: 520px)').matches) open(id);
        }}>
        <span>0{i + 1}</span><strong>{t(title)}</strong>
        <small>{id === 'devices' && (connected || sensor) && <i className="signal" />}{summary[id]}</small>
      </button>)}
    </div>
    <div className={'step-content step-' + active} key={rider}>
      {active === 'routes' ? <RoutePicker add={() => open('add')} /> : active === 'devices'
        ? <><h2>{t('Devices')}</h2><DevicePanel showPairing setup /></>
        : <WorkoutPicker />}
    </div>
  </aside>;
}
