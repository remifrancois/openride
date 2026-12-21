import { useTranslation } from '@/app/preferences';
import { Activity, Bike, Bluetooth, Cable, Check, HeartPulse, Radio, Unplug, Zap } from 'lucide-react';
import { useRideStore, type RideStore } from '@/player/ride-store';
import { pluginRegistry } from '@/trainer/plugins';
import { Range } from '@/app/Dialog';
import { insecureDeviceContext, accessIssue } from '@/trainer/access';

const choices = [
  ['ftms-trainer', Bluetooth, 'Smart trainer', 'Bluetooth FTMS'],
  ['ant-fec-trainer', Cable, 'ANT+ trainer', 'FE-C via USB'],
  ['ble-power-meter', Zap, 'Power meter', 'Bluetooth CPS'],
  ['ble-heart-rate', HeartPulse, 'Heart rate', 'Bluetooth HR'],
  ['ble-cadence-speed', Activity, 'Cadence', 'Bluetooth CSC'],
] as const;

export function DemoControls() {
  const t = useTranslation();
  const watts = useRideStore(s => s.demoPowerW);
  const set = useRideStore(s => s.setDemoPower);
  const erg = useRideStore(s => s.mode === 'power' || s.virtualShifting || s.workoutTargetW != null);
  if (erg) return <p className="muted">{t('Demo power follows the current ERG target.')}</p>;
  return <div className="demo-controls">
    <Range label={t('Demo power')} min={0} max={900} step={5} value={watts ?? 200} unit="W" change={set} />
    <div className="inline-controls">
      <button className="minor" aria-pressed={watts === 0} onClick={() => set(0)}>{t('Coast')}</button>
      <button className="minor" aria-pressed={watts == null} onClick={() => set(null)}>{t('Auto')}</button>
    </div>
  </div>;
}

function pairingBusy(s: RideStore) {
  return Boolean(s.connectingPlugin || s.calibrating || s.connection === 'disconnecting' ||
    s.saving || s.rideState.status === 'riding' || s.lastSavedActivityId);
}

export function ConnectedDevices() {
  const t = useTranslation();
  const s = useRideStore();
  const busy = pairingBusy(s);
  const idle = s.rideState.status === 'idle';
  const caps = s.trainerCaps;
  const trainer = !s.useMock && s.trainerName;
  return <>
    {trainer && <div className="pair-card stack">
      <div className="split"><strong>{trainer}</strong>
        <button className="minor" disabled={busy} onClick={() => void s.disconnectTrainer()}><Unplug /> {t('Disconnect')}</button></div>
      <p className="muted">{[t(s.connection), caps?.power && t('Power'), caps?.cadence && t('Cadence'),
        caps?.simulation && t('Slope'), caps?.erg && 'ERG', caps?.resistance && t('Resistance'),
        !caps?.controllable && t('Read only')].filter(Boolean).join(' · ')}</p>
      {s.trainerTelemetry && <strong>{s.trainerTelemetry.power ?? '—'} W · {s.trainerTelemetry.cadence ?? '—'} {t('rpm')}</strong>}
      {s.connection === 'connected' && caps?.controllable && caps.spinDown !== false && <button className="outline" disabled={!idle || busy}
        onClick={() => void s.calibrate()}>{s.calibrating ? t('Calibrating…') : t('Start spindown calibration')}</button>}
      {s.calibrationMessage && <p role="status">{t(s.calibrationMessage)}</p>}
    </div>}
    {s.sensors.map(sensor => <div key={sensor.id} className="pair-card split">
      <span>{sensor.name}<small>{[t(sensor.status), sensor.power != null && sensor.power + ' W',
        sensor.cadence != null && sensor.cadence + t(' rpm'), sensor.heartRate && sensor.heartRate + ' bpm'].filter(Boolean).join(' · ')}</small></span>
      <button className="icon-btn" disabled={busy} aria-label={t('Disconnect ') + sensor.name}
        onClick={() => void s.disconnectSensor(sensor.id)}><Unplug /></button>
    </div>)}
    {s.deviceMessage && <p role="status" className="warning">{t(s.deviceMessage)}</p>}
  </>;
}

export function DevicePanel({ showPairing = false, setup = false }: { showPairing?: boolean; setup?: boolean }) {
  const t = useTranslation();
  const s = useRideStore();
  const idle = s.rideState.status === 'idle';
  const busy = pairingBusy(s);
  const trainer = !s.useMock && s.trainerName;
  const bluetooth = !!pluginRegistry.get('ftms-trainer')?.isAvailable();
  const usb = !!pluginRegistry.get('ant-fec-trainer')?.isAvailable();
  const issue = accessIssue(bluetooth, usb);
  return <div className="stack">
    <div className="tabs">
      <button disabled={busy || !idle} aria-pressed={s.useMock} onClick={() => s.setUseMock(true)}><Bike /> {t('Demo power')}</button>
      <button disabled={busy || !idle} aria-pressed={!s.useMock} onClick={() => s.setUseMock(false)}><Radio /> {t('My devices')}</button>
    </div>
    {s.useMock && <>
      <DemoControls />
      <p className="muted">{t('Train with simulated watts. Demo rides have a separate segment history. Choose My devices to pair your trainer.')}</p>
    </>}
    <ConnectedDevices />
    {(!s.useMock || showPairing) && <>
      <div className="pair-options">
        {choices.map(([id, Icon, title, type]) => {
          const plugin = pluginRegistry.get(id);
          const paired = Boolean(trainer && plugin?.kind === 'trainer') ||
            s.sensors.some(d => d.kind === plugin?.kind && d.status === 'connected');
          return <button className="option" key={id} disabled={busy || paired || (!idle && s.useMock) || !plugin?.isAvailable()}
            title={t(plugin?.unavailableReason() ?? type)} onClick={() => void s.connectPlugin(id)}>
            <Icon /><span>{t(setup && id === 'ftms-trainer' ? 'Find Bluetooth device' : setup && id === 'ant-fec-trainer' ? 'Find ANT+ devices' : title)}<small>{s.connectingPlugin === id ? t('Pairing…') : t(type)}</small></span>
            {paired && plugin?.kind !== 'trainer' && <Check className="lime" />}
          </button>;
        })}
      </div>
      {issue && <p role="status" className="warning">{t(issue)}
        {!bluetooth && !usb && !insecureDeviceContext() && <strong className="block mt-1 select-all">{window.location.origin}</strong>}
      </p>}
      <p className="muted">{t('Wake the trainer and disconnect other cycling apps before pairing. A separate power meter takes priority. Speed follows the simulated road. Bluetooth and USB availability depends on your browser.')}</p>
    </>}
  </div>;
}
