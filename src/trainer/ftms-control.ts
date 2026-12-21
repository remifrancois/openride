import { debug } from '@/debug/logger';
import { parseControlPointResponse } from './ftms-codec';

const REASONS: Record<number, string> = {
  2: 'unsupported command',
  3: 'invalid parameter',
  4: 'operation failed',
  5: 'control denied. Close other trainer apps and reconnect',
};

export class FtmsError extends Error {
  constructor(public readonly resultCode: number, label: string) {
    super('Trainer rejected ' + label + ' (' + (REASONS[resultCode] ?? 'unknown result') + ').');
  }
}

export const FTMS_TIMEOUT_MS = 4000;

/**
 * An ATT write response confirms delivery only. The trainer subsequently
 * indicates 80 <request opcode> <result code> on the same characteristic.
 * Both must arrive before the next GATT operation is allowed to start.
 */
export class FtmsControl {
  private pending: {
    opcode: number;
    receive: (result: DataView) => void;
    fail: (error: Error) => void;
  } | null = null;
  private closed = false;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly characteristic: BluetoothRemoteGATTCharacteristic) {}

  request(command: Uint8Array, label: string, current = () => true): Promise<DataView | undefined> {
    const run = this.tail.then(() => {
      if (!current()) return undefined;
      if (this.closed) throw new Error('Trainer control is unavailable. Reconnect the device.');
      return this.transmit(command, label);
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async transmit(command: Uint8Array, label: string): Promise<DataView> {
    const opcode = command[0];
    let timeout: ReturnType<typeof setTimeout>;
    const ack = new Promise<DataView>((receive, fail) => {
      this.pending = { opcode, receive, fail };
    });
    const abort = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        this.closed = true; // a delayed reply cannot be matched to a later command
        reject(new Error('Trainer did not confirm ' + label + '. Reconnect the device.'));
      }, FTMS_TIMEOUT_MS);
    });
    try {
      debug.ble('tx', 'FTMS ' + label, command);
      const c = this.characteristic;
      const write = typeof c.writeValueWithResponse === 'function'
        ? c.writeValueWithResponse(command as BufferSource)
        : c.writeValue(command as BufferSource);
      const [, response] = await Promise.race([Promise.all([write, ack]), abort]);
      const result = parseControlPointResponse(response);
      if (!result.success) throw new FtmsError(result.resultCode, label);
      return response;
    } finally {
      clearTimeout(timeout!);
      this.pending = null;
    }
  }

  indicate(view: DataView): void {
    const result = parseControlPointResponse(view);
    if (!result.isResponse || result.requestOp !== this.pending?.opcode) return;
    this.pending.receive(new DataView(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)));
  }

  close(reason = 'Trainer disconnected.'): void {
    this.closed = true;
    this.pending?.fail(new Error(reason));
  }
}
