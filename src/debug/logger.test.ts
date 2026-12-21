import { describe, it, expect, beforeEach } from 'vitest';
import { debug, toHex } from './logger';

describe('toHex', () => {
  it('renders bytes as space-separated hex', () => {
    expect(toHex([0x00, 0x0a, 0xff])).toBe('00 0a ff');
    expect(toHex(Uint8Array.of(0x11, 0x02))).toBe('11 02');
  });
});

describe('DebugLogger', () => {
  beforeEach(() => {
    debug.mirrorConsole = false;
    debug.clear();
    debug.setMinLevel('debug');
    debug.setEnabled(false);
  });

  it('drops events when disabled (near-zero overhead)', () => {
    debug.setEnabled(false);
    debug.clear();
    debug.info('system', 'should not record');
    expect(debug.snapshot()).toHaveLength(0);
  });

  it('records events when enabled', () => {
    debug.setEnabled(true);
    debug.clear();
    debug.info('telemetry', 'power', { watts: 210 });
    const snap = debug.snapshot();
    expect(snap).toHaveLength(1);
    expect(snap[0]).toMatchObject({ category: 'telemetry', level: 'info', message: 'power' });
    expect(snap[0].data).toEqual({ watts: 210 });
  });

  it('filters below the minimum level', () => {
    debug.setEnabled(true);
    debug.clear();
    debug.setMinLevel('warn');
    debug.debug('ble', 'noisy');
    debug.info('ble', 'still noisy');
    debug.warn('ble', 'important');
    const snap = debug.snapshot();
    expect(snap).toHaveLength(1);
    expect(snap[0].message).toBe('important');
  });

  it('logs BLE frames as hex with a direction', () => {
    debug.setEnabled(true);
    debug.clear();
    debug.ble('tx', 'set sim', Uint8Array.of(0x11, 0x00, 0x00), { grade: 0 });
    const [e] = debug.snapshot();
    expect(e.dir).toBe('tx');
    expect(e.category).toBe('ble');
    expect(e.data).toMatchObject({ hex: '11 00 00', decoded: { grade: 0 } });
  });

  it('notifies subscribers and supports unsubscribe', () => {
    debug.setEnabled(true);
    debug.clear();
    let calls = 0;
    const unsub = debug.subscribe(() => calls++);
    const afterSub = calls; // subscribe emits current buffer immediately
    debug.info('engine', 'tick');
    expect(calls).toBeGreaterThan(afterSub);
    unsub();
    const before = calls;
    debug.info('engine', 'tick2');
    expect(calls).toBe(before);
  });

  it('caps the ring buffer', () => {
    debug.setEnabled(true);
    debug.clear();
    for (let i = 0; i < 2100; i++) debug.debug('system', `evt ${i}`);
    expect(debug.snapshot().length).toBeLessThanOrEqual(2000);
  });

  it('exports a readable text log', () => {
    debug.setEnabled(true);
    debug.clear();
    debug.info('sim', 'grade', { g: 5 });
    const text = debug.export();
    expect(text).toContain('sim');
    expect(text).toContain('grade');
  });
});
