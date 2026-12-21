import { useLayoutEffect, useState } from 'react';
import { Bluetooth, BluetoothConnected, ChevronDown, Globe2, Moon, Sun } from 'lucide-react';
import { useRideStore } from '@/player/ride-store';
import { DevicePanel } from '@/devices/DevicePanel';
import type { ConnectionStatus } from '@/trainer/types';
import { Dialog } from './Dialog';
import { usePreferences, useTranslation } from './preferences';

const trainerText: Record<ConnectionStatus, string> = {
  idle: 'Trainer disconnected', scanning: 'Looking for trainer…', connecting: 'Connecting trainer…',
  connected: 'Trainer connected', reconnecting: 'Reconnecting trainer…',
  disconnecting: 'Disconnecting trainer…', failed: 'Trainer connection failed',
};

export function HeaderControls() {
  const t = useTranslation();
  const { theme, setTheme, language, setLanguage } = usePreferences();
  const [dialog, show] = useState(false);
  const mock = useRideStore(s => s.useMock);
  const status = useRideStore(s => s.connection);
  const name = useRideStore(s => s.trainerName);
  const plugin = useRideStore(s => s.connectingPlugin);
  const activeDemo = useRideStore(s => s.useMock && s.rideState.status !== 'idle');
  const riding = useRideStore(s => s.rideState.status === 'riding');
  const pairing = plugin === 'ftms-trainer' || plugin === 'ant-fec-trainer';
  const state = pairing ? 'connecting' : mock ? 'idle' : status;
  const connected = state === 'connected';
  const label = t(trainerText[state]) + (name && !mock && connected ? ' · ' + name : '');
  const action = t('Connect my devices');
  const themeLabel = theme === 'dark' ? t('Switch to light mode') : t('Switch to dark mode');
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101718' : '#f7f9f8');
  }, [theme, language]);

  return <>
    <button className="trainer-link" aria-label={action} aria-describedby="trainer-status" aria-haspopup="dialog"
      title={action + ' · ' + label} data-connection={state} onClick={() => show(true)}>
      {connected ? <BluetoothConnected /> : <Bluetooth />}
      <span><strong>{action}</strong>
        <small id="trainer-status" role="status" aria-live="polite"><i />{label}</small>
      </span>
    </button>
    <button className="appearance" type="button" aria-label={themeLabel} title={themeLabel}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? <Sun /> : <Moon />}
    </button>
    <label className="language-control">
      <Globe2 /><span aria-hidden="true">{language.toUpperCase()}</span><ChevronDown />
      <select aria-label={t('Language')} value={language} onChange={e => setLanguage(e.target.value === 'fr' ? 'fr' : 'en')}>
        <option value="fr" lang="fr">Français</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
    {dialog && <Dialog title={action} close={() => show(false)}>
      <p className="device-status">{label}</p>
      {activeDemo && <p className="warning mb-3">{t('To pair a trainer, finish this demo ride first.')}</p>}
      {riding && !activeDemo && <button className="outline mb-4" onClick={useRideStore.getState().pause}>
        {t('Pause to change devices')}
      </button>}
      <DevicePanel showPairing />
      <button className="primary done" onClick={() => show(false)}>{t('Done')}</button>
    </Dialog>}
  </>;
}
