import { integrateMotion, airDensityAt, type MotionState } from '@/physics/physics';
import { DEFAULT_RIDER } from '@/ride-engine/types';
import type { PeerState, RaceConfig, RaceJoinInfo, RaceTransport, Unsubscribe } from './types';

const BOT_NAMES = [
  'Ana', 'Ben', 'Cara', 'Devi', 'Elio', 'Fumi', 'Gala', 'Hugo', 'Ivo', 'Juno',
  'Kai', 'Lena', 'Milo', 'Nadi', 'Omar', 'Pia', 'Quin', 'Rae', 'Sven', 'Tomo',
  'Uma', 'Vik', 'Wren', 'Xan', 'Yara', 'Zed',
];

interface Bot {
  peer: PeerState;
  power: number;
  phase: number;
  motion: MotionState;
}

/** All pacers share the rider's clock and the same road, altitude and power model. */
export class LocalRaceTransport implements RaceTransport {
  readonly kind = 'local' as const;
  private bots: Bot[] = [];
  private cbs = new Set<(peers: PeerState[]) => void>();
  private length = 0;
  private time = 0;

  constructor(private readonly terrain = (_d: number) => ({ gradePercent: 0, elevationM: 0 })) {}

  async join(config: RaceConfig): Promise<RaceJoinInfo> {
    this.length = config.routeDistanceM;
    this.time = 0;
    const count = Math.max(0, Math.min(config.fieldSize ?? 5, config.capacityPerBatch - 1));
    this.bots = Array.from({ length: count }, (_, i) => ({
      // Evenly distributed relative to the local rider's FTP. Keep a
      // deterministic field so a rematch is reproducible.
      power: (config.ftpWatts ?? 220) * (0.62 + 0.58 * ((i + 1) / (count + 1))),
      phase: i * 2.4,
      motion: { v: 0, distanceM: 0 },
      peer: {
        id: 'bot-' + i,
        name: BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? ' ' + (1 + Math.floor(i / BOT_NAMES.length)) : ''),
        distanceM: 0, speedKmh: 0, powerW: 0, finished: false, isBot: true,
      },
    }));
    return { peerId: 'local-self', batchIndex: 0, batchSize: count + 1 };
  }

  sendState(state: PeerState) {
    const until = state.elapsedMs ?? this.time;
    if (!Number.isFinite(until) || until <= this.time) return;
    // The host advances the clock only when riding. The gap is bounded by
    // the engine tick ceiling plus the 200 ms broadcast cadence.
    this.time = Math.max(this.time, until - 1000);
    while (this.time < until) {
      const dt = Math.min(100, until - this.time);
      for (const bot of this.bots) {
        const { peer, motion } = bot;
        if (peer.finished) continue;
        const { gradePercent, elevationM } = this.terrain(motion.distanceM);
        const surge = 0.06 * Math.sin(this.time / 14000 + bot.phase);
        const effort = this.length - motion.distanceM < 150 ? 1.12 : 1;
        peer.powerW = Math.round(bot.power * effort * (1 + surge));
        bot.motion = integrateMotion(motion, {
          powerW: peer.powerW, gradePercent, rho: airDensityAt(elevationM),
        }, DEFAULT_RIDER, dt / 1000);
        peer.distanceM = Math.min(this.length, bot.motion.distanceM);
        peer.speedKmh = bot.motion.v * 3.6;
        if (peer.distanceM >= this.length) {
          peer.finished = true;
          peer.finishMs = this.time + dt * (this.length - motion.distanceM) / (bot.motion.distanceM - motion.distanceM);
          peer.speedKmh = 0;
          peer.powerW = 0;
        }
      }
      this.time += dt;
    }
    const peers = this.snapshot();
    this.cbs.forEach(cb => cb(peers));
  }

  private snapshot() { return this.bots.map(bot => ({ ...bot.peer })); }

  onPeers(cb: (peers: PeerState[]) => void): Unsubscribe {
    this.cbs.add(cb);
    cb(this.snapshot());
    return () => this.cbs.delete(cb);
  }

  leave(): void {
    this.bots = [];
    this.cbs.clear();
  }
}
