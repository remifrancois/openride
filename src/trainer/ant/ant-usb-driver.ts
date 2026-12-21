/**
 * ANT+ USB stick driver over WebUSB.
 *
 * Supports the ubiquitous Dynastream/Garmin ANT+ sticks (ANTUSB-m / ANTUSB2)
 * exposed as vendor-specific USB devices — Chrome/Edge only. The stick is a
 * serial bridge: framed ANT messages go out over a bulk-OUT endpoint and come
 * back on bulk-IN.
 *
 * Note for Windows users: WebUSB requires the WinUSB driver on the stick
 * (replaceable with Zadig); the default libusb/ANT driver blocks browser access.
 */

import { insecureDeviceContext } from '../access';
import { MSG, AntFrameParser, type AntMessage } from './ant-codec';
import { debug } from '@/debug/logger';

/** Dynastream Innovations (Garmin) vendor + known ANT stick product ids. */
export const ANT_USB_FILTERS: { vendorId: number; productId?: number }[] = [
  { vendorId: 0x0fcf, productId: 0x1008 }, // ANTUSB2
  { vendorId: 0x0fcf, productId: 0x1009 }, // ANTUSB-m
  { vendorId: 0x0fcf }, // any Dynastream device
];

export function isWebUsbAvailable(): boolean {
  return !insecureDeviceContext() && typeof navigator !== 'undefined' && typeof navigator.usb?.requestDevice === 'function';
}

export class AntUsbStick {
  private device: USBDevice | null = null;
  private inEndpoint = 1;
  private outEndpoint = 1;
  private reading = false;
  private generation = 0;
  private failure?: (reason: Error) => void;
  private parser = new AntFrameParser();
  private listeners = new Set<(msg: AntMessage) => void>();

  get connected(): boolean {
    return this.device?.opened ?? false;
  }

  get productName(): string {
    return this.device?.productName ?? 'ANT+ USB stick';
  }

  /** Prompt the user to pick an ANT+ stick and claim its bulk interface. */
  async open(): Promise<void> {
    if (!isWebUsbAvailable()) {
      throw new Error('WebUSB is unavailable — use Chrome/Edge on desktop.');
    }
    const device = await navigator.usb.requestDevice({ filters: ANT_USB_FILTERS });
    this.device = device;
    try {
      await device.open();
      if (device.configuration === null) await device.selectConfiguration(1);
      const iface = device.configuration?.interfaces.find(i =>
        ['in', 'out'].every(direction => i.alternate.endpoints.some(e => e.type === 'bulk' && e.direction === direction)),
      );
      if (!iface) throw new Error('No ANT+ bulk input/output interface found.');
      await device.claimInterface(iface.interfaceNumber);
      for (const ep of iface.alternate.endpoints) {
        if (ep.type !== 'bulk') continue;
        if (ep.direction === 'in') this.inEndpoint = ep.endpointNumber;
        else this.outEndpoint = ep.endpointNumber;
      }
    } catch (error) {
      await this.close();
      throw error;
    }
    this.parser.reset();
    this.startReadLoop();
    debug.info('plugin', `ANT+ stick opened: ${this.productName}`);
  }

  async close(): Promise<void> {
    this.reading = false;
    this.generation++;
    const device = this.device;
    this.device = null;
    try {
      await device?.close();
    } catch {
      /* ignore */
    }
  }

  onFailure(cb: (reason: Error) => void) {
    this.failure = cb;
    return () => { this.failure = undefined; };
  }

  async send(frame: Uint8Array): Promise<void> {
    if (!this.device) throw new Error('ANT+ stick not open');
    if (frame[2] !== MSG.SET_NETWORK_KEY) debug.ble('tx', 'ANT frame', frame);
    const result = await this.device.transferOut(this.outEndpoint, frame as BufferSource);
    if (result.status !== 'ok' || result.bytesWritten !== frame.byteLength) {
      throw new Error('ANT+ USB write failed.');
    }
  }

  onMessage(cb: (msg: AntMessage) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private startReadLoop(): void {
    const generation = ++this.generation;
    this.reading = true;
    void (async () => {
      while (this.reading && this.device?.opened && this.generation === generation) {
        try {
          const result = await this.device.transferIn(this.inEndpoint, 64);
          if (!this.reading || this.generation !== generation) return;
          if (result.status !== 'ok') throw new Error('ANT+ USB read failed.');
          if (result.data && result.data.byteLength > 0) {
            const bytes = new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength);
            for (const msg of this.parser.push(bytes)) {
              debug.ble('rx', `ANT msg 0x${msg.msgId.toString(16)}`, msg.payload);
              this.listeners.forEach((cb) => cb(msg));
            }
          }
        } catch (e) {
          if (this.reading && this.generation === generation) {
            this.reading = false;
            this.failure?.(e instanceof Error ? e : new Error('ANT+ USB disconnected.'));
            debug.warn('ble', `ANT read loop ended: ${e instanceof Error ? e.message : 'error'}`);
          }
          break;
        }
      }
    })();
  }
}
