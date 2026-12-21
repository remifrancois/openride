import { create } from 'zustand';
import type { PeerState, RaceConfig, RaceTransport } from './types';
import { computeStandings, type StandingRow } from './race-utils';
import { LocalRaceTransport } from './local-transport';
import { WebSocketRaceTransport } from './websocket-transport';
import { useRideStore, setDraftFactorProvider, terrainAt } from '@/player/ride-store';
import { useRiderStore } from '@/rider/rider-store';
import { draftFactor } from './drafting';

const WS_URL = import.meta.env.VITE_RACE_WS_URL as string | undefined;
export const relayAvailable = Boolean(WS_URL);
const CAPACITY = 100;
const BROADCAST_MS = 200;

export interface RaceStore {
  inRace: boolean;
  joining: boolean;
  transportKind: 'local' | 'ws' | null;
  roomId: string | null;
  batchIndex: number;
  batchSize: number;
  capacityPerBatch: number;
  fieldSize: number;
  peers: PeerState[];
  standings: StandingRow[];
  selfPeerId: string | null;
  myPlace: number;
  finished: boolean;
  error: string | null;

  setFieldSize: (n: number) => void;
  joinRace: (roomId?: string, online?: boolean) => Promise<void>;
  leaveRace: () => void;
}

export const useRaceStore = create<RaceStore>((set, get) => {
  let transport: RaceTransport | undefined;
  let sentAt = -Infinity;
  let generation = 0;
  let stopListening: (() => void) | undefined;

  function self(): PeerState {
    const st = useRideStore.getState().rideState;
    const finished = st.status === 'finished';
    return {
      id: get().selfPeerId ?? 'self', name: useRiderStore.getState().user.name,
      distanceM: st.distanceM, speedKmh: st.speedKmh, powerW: st.powerW, finished,
      elapsedMs: st.elapsedMs, finishMs: finished ? st.elapsedMs : undefined,
    };
  }

  function standingsFor(field: PeerState[]) {
    const rider = self();
    const peers = field.filter(p => p.id !== rider.id);
    const standings = computeStandings(rider, peers);
    const myPlace = standings.findIndex(r => r.isSelf) + 1;
    set({ peers, standings, myPlace, batchSize: Math.max(get().batchSize, standings.length) });
  }

  useRideStore.subscribe((ride, prev) => {
    if (!get().inRace && !get().joining) return;
    const st = ride.rideState;
    if (ride.routeId !== prev.routeId || ride.workoutName || ride.loadingRoute ||
      (st.status === 'idle' && prev.rideState.status !== 'idle')) {
      get().leaveRace();
      return;
    }
    if (!transport || !get().inRace || get().finished || st === prev.rideState) return;
    if ((st.status !== 'riding' && st.status !== 'finished') || st.autoPaused) return;
    if (st.elapsedMs - sentAt < BROADCAST_MS && st.status !== 'finished') return;
    sentAt = st.elapsedMs;
    const rider = self();
    transport.sendState(rider);
    if (transport.kind === 'ws') standingsFor(get().peers);
    if (rider.finished) {
      // The local transport advanced the field to the same fractional
      // finish time before publishing the standings.
      const place = get().myPlace;
      set({ finished: true });
      useRideStore.setState({ raceResult: { place, batchSize: get().batchSize, kind: transport.kind } });
    }
  });

  return {
    inRace: false, joining: false, transportKind: null, roomId: null,
    batchIndex: 0, batchSize: 0, capacityPerBatch: CAPACITY, fieldSize: 5,
    peers: [], standings: [], selfPeerId: null, myPlace: 0, finished: false, error: null,

    setFieldSize(n) {
      if (!get().inRace && Number.isFinite(n)) set({ fieldSize: Math.max(1, Math.min(CAPACITY - 1, Math.round(n))) });
    },

    async joinRace(roomId, online = false) {
      const ride = useRideStore.getState();
      if (ride.rideState.status !== 'idle' || !ride.routeId || ride.loadingRoute || ride.workoutName) {
        set({ error: 'Choose a course without a workout before joining a race.' });
        return;
      }
      if (online && !WS_URL) { set({ error: 'No race relay configured.' }); return; }
      get().leaveRace();
      const request = ++generation;
      const config: RaceConfig = {
        roomId: roomId?.trim().slice(0, 60) || 'open-' + ride.routeId,
        routeId: ride.routeId, routeName: ride.routeName ?? undefined, routeDistanceM: ride.totalDistanceM,
        capacityPerBatch: CAPACITY, fieldSize: get().fieldSize, ftpWatts: ride.ftpWatts,
      };
      const user = useRiderStore.getState().user;
      const channel: RaceTransport = online && WS_URL ? new WebSocketRaceTransport(WS_URL) : new LocalRaceTransport(terrainAt);
      transport = channel;
      set({ joining: true, error: null });
      try {
        const info = await channel.join(config, { id: user.id, name: user.name });
        if (generation !== request || useRideStore.getState().rideState.status !== 'idle') {
          channel.leave();
          if (generation === request) get().leaveRace();
          return;
        }
        sentAt = -Infinity;
        set({
          inRace: true, joining: false, transportKind: channel.kind, roomId: config.roomId,
          batchIndex: info.batchIndex, batchSize: info.batchSize,
          selfPeerId: info.peerId, finished: false, peers: [],
        });
        standingsFor([]);
        const stopPeers = channel.onPeers(peers => {
          if (request === generation && !get().finished) standingsFor(peers);
        });
        const stopClosing = channel.onDisconnect?.(() => {
          if (request !== generation || get().finished) return;
          get().leaveRace();
          set({ error: 'Relay disconnected. Your ride is continuing solo.' });
        });
        stopListening = () => { stopPeers(); stopClosing?.(); };
        setDraftFactorProvider(() => draftFactor(useRideStore.getState().rideState.distanceM, get().peers));
      } catch (error) {
        if (generation !== request) return;
        get().leaveRace();
        set({ error: error instanceof Error ? error.message : 'Could not join this race.' });
      }
    },

    leaveRace() {
      generation++;
      stopListening?.();
      stopListening = undefined;
      transport?.leave();
      transport = undefined;
      setDraftFactorProvider(undefined);
      set({
        inRace: false, joining: false, transportKind: null, roomId: null, batchSize: 0,
        peers: [], standings: [], myPlace: 0, finished: false, selfPeerId: null, error: null,
      });
    },
  };
});
