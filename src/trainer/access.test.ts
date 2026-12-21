import { afterEach, expect, it, vi } from 'vitest';
import { accessIssue } from './access';
import { isWebBluetoothAvailable } from './ftms-device';
import { isWebUsbAvailable } from './ant/ant-usb-driver';

afterEach(() => vi.unstubAllGlobals());

it('distinguishes browser limitations from an insecure page', () => {
  vi.stubGlobal('isSecureContext', true);
  expect(accessIssue(false, false)).toContain('desktop Chrome or Edge');
  expect(accessIssue(false, false)).not.toContain('HTTPS');
  expect(accessIssue(false, true)).toContain('Web Bluetooth');
  expect(accessIssue(true, false)).toContain('WebUSB');
  expect(accessIssue(true, true)).toBeUndefined();
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: vi.fn() }, usb: { requestDevice: vi.fn() } });
  expect(isWebBluetoothAvailable() && isWebUsbAvailable()).toBe(true);
  vi.stubGlobal('isSecureContext', false);
  expect(isWebBluetoothAvailable() || isWebUsbAvailable()).toBe(false);
  expect(accessIssue(false, false)).toContain('HTTPS');
});
