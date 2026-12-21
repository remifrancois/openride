/**
 * Built-in device plugins.
 *
 * Trainers: FTMS (Web Bluetooth) + a hardware-free mock.
 * Sensors:  power meter (CPS), heart-rate (HRS), cadence/speed (CSC) over BLE.
 * ANT+/FE-C: uses a compatible ANT+ stick through WebUSB.
 */

import { BleFtmsTrainer, isWebBluetoothAvailable } from '../ftms-device';
import { MockTrainerDevice } from '../mock-device';
import { BlePowerMeter, BleHeartRate, BleCadenceSpeed } from '../sensors/ble-sensors';
import { AntFecTrainer } from '../ant/ant-fec-device';
import { isWebUsbAvailable } from '../ant/ant-usb-driver';
import { accessIssue } from '../access';
import { debug } from '@/debug/logger';
import type { DevicePlugin } from './types';

function bleReason(): string | undefined {
  return accessIssue(isWebBluetoothAvailable(), true);
}

export const ftmsTrainerPlugin: DevicePlugin = {
  id: 'ftms-trainer',
  name: 'Smart trainer (Bluetooth FTMS)',
  description: 'FTMS trainers, bikes and rollers with automatic grade limits for known brands.',
  kind: 'trainer',
  protocol: 'ble-ftms',
  isAvailable: isWebBluetoothAvailable,
  unavailableReason: bleReason,
  async connect() {
    const device = new BleFtmsTrainer();
    await device.connect();
    return { type: 'trainer', device };
  },
};

/** A rolling power program for the mock trainer (surges + recovery). */
function mockPowerProgram(elapsedMs: number): number {
  const t = elapsedMs / 1000;
  return Math.max(0, Math.round(210 + 60 * Math.sin(t / 12) + 12 * Math.sin(t * 1.7)));
}

export const mockTrainerPlugin: DevicePlugin = {
  id: 'mock-trainer',
  name: 'Mock trainer (no hardware)',
  description: 'A deterministic virtual trainer for testing and demos — rides without any device.',
  kind: 'trainer',
  protocol: 'mock',
  isAvailable: () => true,
  unavailableReason: () => undefined,
  async connect() {
    const device = new MockTrainerDevice({ powerFn: mockPowerProgram });
    await device.connect();
    debug.info('plugin', 'Demo trainer ready');
    return { type: 'trainer', device };
  },
};

export const powerMeterPlugin: DevicePlugin = {
  id: 'ble-power-meter',
  name: 'Power meter (Bluetooth CPS)',
  description: 'Pedal/crank/hub power meters speaking the Cycling Power Service (0x1818). Overrides trainer power.',
  kind: 'power-meter',
  protocol: 'ble-cps',
  isAvailable: isWebBluetoothAvailable,
  unavailableReason: bleReason,
  async connect() {
    const sensor = new BlePowerMeter();
    await sensor.connect();
    return { type: 'sensor', sensor };
  },
};

export const heartRatePlugin: DevicePlugin = {
  id: 'ble-heart-rate',
  name: 'Heart-rate monitor (Bluetooth HRS)',
  description: 'Chest straps & optical HR monitors speaking the Heart Rate Service (0x180D).',
  kind: 'heart-rate',
  protocol: 'ble-hrs',
  isAvailable: isWebBluetoothAvailable,
  unavailableReason: bleReason,
  async connect() {
    const sensor = new BleHeartRate();
    await sensor.connect();
    return { type: 'sensor', sensor };
  },
};

export const cadenceSpeedPlugin: DevicePlugin = {
  id: 'ble-cadence-speed',
  name: 'Cadence / speed sensor (Bluetooth CSC)',
  description: 'Speed & cadence sensors speaking the CSC Service (0x1816).',
  kind: 'cadence-speed',
  protocol: 'ble-csc',
  isAvailable: isWebBluetoothAvailable,
  unavailableReason: bleReason,
  async connect() {
    const sensor = new BleCadenceSpeed();
    await sensor.connect();
    return { type: 'sensor', sensor };
  },
};

export const antFecPlugin: DevicePlugin = {
  id: 'ant-fec-trainer',
  name: 'Smart trainer (ANT+ FE-C over USB)',
  description:
    'ANT+ FE-C trainers via a Garmin/Dynastream ANT+ USB stick (WebUSB). Pairs with the first FE-C trainer in range; SIM + ERG + resistance control.',
  kind: 'trainer',
  protocol: 'ant-fec',
  isAvailable: isWebUsbAvailable,
  unavailableReason: () => accessIssue(true, isWebUsbAvailable()),
  async connect() {
    const device = new AntFecTrainer();
    await device.connect();
    return { type: 'trainer', device };
  },
};

export const BUILTIN_PLUGINS: DevicePlugin[] = [
  ftmsTrainerPlugin,
  mockTrainerPlugin,
  powerMeterPlugin,
  heartRatePlugin,
  cadenceSpeedPlugin,
  antFecPlugin,
];
