/**
 * Debug command interpreter — a tiny "shell" for on-demand diagnostics from the
 * Debug console. Read-only inspection plus a couple of safe toggles.
 */

import { translate as tr } from '@/app/preferences';
import { debug, type DebugLevel } from './logger';
import { pluginRegistry } from '@/trainer/plugins';
import { isWebBluetoothAvailable } from '@/trainer/ftms-device';
import { useRideStore } from '@/player/ride-store';

const HELP = [
  'commands:',
  '  help              — this help',
  '  state             — current ride state snapshot',
  '  devices | plugins — list device plugins + connected devices',
  '  caps              — connected trainer capabilities + ranges + live telemetry',
  '  sensors           — connected sensors',
  '  resistance <n>    — app→trainer: set resistance level (strength on wheel)',
  '  erg <w>           — app→trainer: set ERG target power (watts)',
  '  level <lvl>       — set min log level (debug|info|warn|error)',
  '  selftest          — environment + plugin availability checks',
  '  clear             — clear the log buffer',
];

export function runDebugCommand(input: string): string[] {
  const [cmd, ...args] = input.split(/\s+/);
  const store = useRideStore.getState();

  switch (cmd.toLowerCase()) {
    case 'help':
      return HELP;

    case 'state': {
      const s = store.rideState;
      return [
        `status=${s.status} elapsed=${(s.elapsedMs / 1000).toFixed(1)}s`,
        `distance=${(s.distanceM / 1000).toFixed(3)}km speed=${s.speedKmh.toFixed(1)}km/h grade=${s.gradePercent.toFixed(1)}%`,
        `power=${Math.round(s.powerW)}W cadence=${s.cadenceRpm ?? '—'}rpm hr=${s.heartRateBpm ?? '—'}bpm laps=${s.laps}`,
        `route="${store.routeName ?? 'none'}" total=${(store.totalDistanceM / 1000).toFixed(2)}km ↑${store.elevationGainM}m`,
        `activeSource=${store.activeSourceId ?? 'none'} lastSimGrade=${store.lastSimGrade ?? '—'}`,
      ];
    }

    case 'devices':
    case 'plugins': {
      const out = pluginRegistry.all().map((p) => {
        const avail = p.isAvailable() ? tr('available') : `${tr('unavailable')} (${tr(p.unavailableReason() ?? '?')})`;
        return `  ${p.id} [${p.protocol}] ${p.kind} — ${avail}`;
      });
      return [
        `connection=${store.connection}`,
        `plugins (${pluginRegistry.all().length}):`,
        ...out,
        `${tr('Connected sensors')}: ${store.sensors.length ? store.sensors.map((s) => `${s.name}(${s.kind})`).join(', ') : tr('none')}`,
      ];
    }

    case 'sensors':
      return store.sensors.length
        ? store.sensors.map((s) => `  ${s.id} — ${s.name} (${s.kind}) [${s.status}]`)
        : ['no sensors connected'];

    case 'caps': {
      const caps = store.trainerCaps;
      if (!caps) return [`connection=${store.connection}`, 'No trainer connected. Connect one, then re-run.'];
      const out = [
        `power=${caps.power} cadence=${caps.cadence} speed=${caps.speed}`,
        `controllable=${caps.controllable} sim=${caps.simulation} erg=${caps.erg} resistance=${caps.resistance}`,
        `maxGrade=${caps.maxGradePercent}%`,
      ];
      if (caps.resistanceRange)
        out.push(`resistanceRange=${caps.resistanceRange.min}..${caps.resistanceRange.max} step ${caps.resistanceRange.increment}`);
      if (caps.powerRange)
        out.push(`powerRange=${caps.powerRange.min}..${caps.powerRange.max}W step ${caps.powerRange.increment}`);
      const t = store.trainerTelemetry;
      if (t)
        out.push(
          `telemetry: power=${t.power ?? '—'}W cadence=${t.cadence ?? '—'} speed=${t.speed != null ? (t.speed * 3.6).toFixed(1) : '—'}km/h dist=${t.distanceM ?? '—'}m res=${t.resistanceLevel ?? '—'} energy=${t.energyKJ ?? '—'}kJ`,
        );
      return out;
    }

    case 'resistance': {
      const level = Number(args[0]);
      if (!Number.isFinite(level)) return ['usage: resistance <level>  (app→trainer strength on the wheel)'];
      store.setResistance(level);
      return [tr('Resistance setting {level}', { level: useRideStore.getState().manualResistance })];
    }

    case 'erg': {
      const w = Number(args[0]);
      if (!Number.isFinite(w)) return ['usage: erg <watts>  (app→trainer ERG target)'];
      store.setTargetPower(w);
      return [tr('ERG setting {watts} W', { watts: useRideStore.getState().manualPowerW })];
    }

    case 'level': {
      const lvl = args[0] as DebugLevel;
      if (!['debug', 'info', 'warn', 'error'].includes(lvl)) return ['usage: level <debug|info|warn|error>'];
      debug.setMinLevel(lvl);
      return [tr('Minimum level set to {level}', { level: lvl })];
    }

    case 'selftest': {
      const results: string[] = [];
      results.push(`web bluetooth: ${isWebBluetoothAvailable() ? 'OK' : tr('unavailable')}`);
      results.push(`${tr('Secure context')}: ${typeof window !== 'undefined' && window.isSecureContext ? 'OK' : tr('unavailable')}`);
      for (const p of pluginRegistry.all()) {
        results.push(`  ${p.id}: ${p.isAvailable() ? tr('available') : tr('unavailable')}`);
      }
      results.push('selftest complete.');
      debug.info('system', 'selftest run from debug shell', { webBluetooth: isWebBluetoothAvailable() });
      return results;
    }

    case 'clear':
      debug.clear();
      return ['log cleared'];

    default:
      return [tr('Unknown command “{cmd}”. Try `help`.', { cmd })];
  }
}
