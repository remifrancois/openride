/**
 * WebSocketRaceTransport — real multiplayer over a WebSocket relay.
 *
 * Configure the server with VITE_RACE_WS_URL. Protocol (JSON messages):
 *   → { type:'join', room, capacity, self:{id,name}, routeId }
 *   ← { type:'joined', peerId, batchIndex, batchSize }
 *   → { type:'state', peer }
 *   ← { type:'peers', peers }   (batch snapshot, others only)
 *   → { type:'leave' }
 *
 * Outgoing state is throttled to ~5 Hz. If the socket fails to open, join()
 * reports the failure to the rider. Local opponents are an explicit choice.
 */

import type { PeerState, RaceConfig, RaceJoinInfo, RaceTransport, Unsubscribe } from './types';
import { sanitizePeers } from './peer-validation';
import { debug } from '@/debug/logger';


export class WebSocketRaceTransport implements RaceTransport {
  readonly kind = 'ws' as const;
  private ws: WebSocket | null = null;
  private cbs = new Set<(peers: PeerState[]) => void>();
  private closed = new Set<() => void>();
  private cancel?: () => void;
  /** Route length used to clamp incoming peer distances (anti-teleport). */
  private routeDistanceM = 0;

  constructor(private readonly url: string) {}

  join(config: RaceConfig, self: { id: string; name: string }): Promise<RaceJoinInfo> {
    this.routeDistanceM = config.routeDistanceM;
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        return reject(e instanceof Error ? e : new Error('WebSocket construction failed'));
      }
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Race server connection timed out'));
          try {
            ws.close();
          } catch {
            /* ignore */
          }
        }
      }, 5000);

      this.cancel = () => {
        clearTimeout(timeout);
        if (!settled) reject(new Error('Race cancelled.'));
        settled = true;
      };
      ws.onopen = () => {
        if (this.ws !== ws) return;
        debug.info('store', `Race WS connected: ${this.url}`);
        ws.send(
          JSON.stringify({
            type: 'join',
            room: config.roomId,
            capacity: config.capacityPerBatch,
            routeId: config.routeId,
            self,
          }),
        );
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws || typeof ev.data !== 'string' || ev.data.length > 128000) return;
        // Never trust the relay: parse defensively and validate every field.
        let msg: { type?: unknown; peers?: unknown; peerId?: unknown; batchIndex?: unknown; batchSize?: unknown };
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        } catch {
          return;
        }
        if (typeof msg !== 'object' || msg === null) return;
        if (msg.type === 'joined' && !settled) {
          settled = true;
          clearTimeout(timeout);
          resolve({
            peerId: typeof msg.peerId === 'string' && msg.peerId ? msg.peerId : self.id,
            batchIndex:
              typeof msg.batchIndex === 'number' && Number.isInteger(msg.batchIndex) && msg.batchIndex >= 0
                ? msg.batchIndex
                : 0,
            batchSize:
              typeof msg.batchSize === 'number' && Number.isInteger(msg.batchSize) && msg.batchSize >= 1
                ? Math.min(msg.batchSize, config.capacityPerBatch)
                : 1,
          });
        } else if (msg.type === 'peers') {
          const peers = sanitizePeers(msg.peers, this.routeDistanceM);
          this.cbs.forEach((cb) => cb(peers));
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Race server connection failed'));
        }
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.cancel?.();
        this.ws = null;
        this.closed.forEach(cb => cb());
      };
    });
  }

  sendState(state: PeerState): void {
    // The race store already sends at 5 Hz. Flush the finish immediately.
    if (this.ws?.readyState === WebSocket.OPEN && (state.finished || this.ws.bufferedAmount < 64_000)) {
      this.ws.send(JSON.stringify({ type: 'state', peer: state }));
    }
  }

  onDisconnect(cb: () => void) {
    this.closed.add(cb);
    return () => this.closed.delete(cb);
  }

  onPeers(cb: (peers: PeerState[]) => void): Unsubscribe {
    this.cbs.add(cb);
    return () => this.cbs.delete(cb);
  }

  leave(): void {
    this.closed.clear();
    this.cancel?.();
    this.cancel = undefined;
    try {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'leave' }));
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.cbs.clear();
  }
}
