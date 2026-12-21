import { useState } from 'react';
import { ArrowUpRight, Plus, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from '@/app/preferences';
import { Dialog } from '@/app/Dialog';
import { useRideStore } from '@/player/ride-store';
import { ConnectedDevices, DevicePanel } from './DevicePanel';

export function DevicesView() {
  const t = useTranslation();
  const [pairing, open] = useState(false);
  const hasDevice = useRideStore(s => !!(!s.useMock && s.trainerName) || s.sensors.length > 0);
  const demo = useRideStore(s => s.useMock && s.rideState.status !== 'idle');
  return <div className="h-full overflow-y-auto">
    <div className="mx-auto max-w-3xl px-5 py-8">
      <div className="split flex-wrap">
        <h1 className="page-title">{t('My devices')}</h1>
        <Link className="minor" to="/compatibility">{t('Device compatibility')} <ArrowUpRight /></Link>
      </div>
      <section className="device-setup stack">
        {!hasDevice && <div className="board-card text-center py-10">
          <Radio className="mx-auto lime mb-3" />
          <h2 className="text-xl">{t('No devices connected')}</h2>
          <p className="muted mt-2">{t('Pair a trainer or sensor to see its live readings here.')}</p>
        </div>}
        <ConnectedDevices />
        {demo && <p className="warning">{t('To pair a trainer, finish this demo ride first.')}</p>}
        <button className="primary self-start" onClick={() => open(true)} aria-haspopup="dialog">
          <Plus /> {t('Add a device')}
        </button>
      </section>
      {pairing && <Dialog title={t('Connect my devices')} close={() => open(false)}>
        <DevicePanel showPairing />
        <button className="primary done" onClick={() => open(false)}>{t('Done')}</button>
      </Dialog>}
    </div>
  </div>;
}
