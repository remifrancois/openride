/**
 * Multiplayer race domain — a transport-agnostic contract for real-time races.
 *
 * Mirrors the app's real+fallback pattern: a real WebSocket transport when a
 * server URL is configured, otherwise a local simulated-field transport (bots).
 * Races are organised into batches of up to `capacityPerBatch` (100) riders.
 */

export type Unsubscribe = () => void;

export interface PeerState {
  id: string;
  name: string;
  /** Curvilinear distance along the shared route (m). */
  distanceM: number;
  speedKmh: number;
  powerW: number;
  finished: boolean;
  elapsedMs?: number;
  finishMs?: number;
  isBot?: boolean;
}

export interface RaceConfig {
  roomId: string;
  routeId?: string;
  routeName?: string;
  routeDistanceM: number;
  ftpWatts?: number;
  /** Max riders per batch/wave. */
  capacityPerBatch: number;
  /** Simulated-field size for the local transport (bots), excluding you. */
  fieldSize?: number;
}

export interface RaceJoinInfo {
  peerId: string;
  batchIndex: number;
  /** Total riders currently in your batch (including you). */
  batchSize: number;
}

export interface RaceTransport {
  readonly kind: 'local' | 'ws';
  join(config: RaceConfig, self: { id: string; name: string }): Promise<RaceJoinInfo>;
  /** Broadcast your latest state to the batch. */
  sendState(state: PeerState): void;
  /** Subscribe to the other riders' states in your batch. */
  onPeers(cb: (peers: PeerState[]) => void): Unsubscribe;
  onDisconnect?(cb: () => void): Unsubscribe;
  leave(): void;
}
