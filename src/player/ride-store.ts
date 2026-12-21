/**
 * Ride store — composition root wiring the Ride Engine, trainer device, power
 * arbiter, elevation provider, destination routing and session recording, and
 * exposing a reactive slice to React via Zustand.
 */

import { create } from 'zustand';
import { readRoad, roadById } from '@/roads/library';
import { RideEngineImpl } from '@/ride-engine/ride-engine';
import {
  PriorityPowerArbiter, STALE_MS,
  TrainerPowerSource,
  ManualPowerSource,
} from '@/ride-engine/power-arbiter';
import { DEFAULT_RIDER, totalRideDistance, type RideState, type RiderProfile, type GeoPoint } from '@/ride-engine/types';
import { onlineProfile, outAndBack, routeFromTrack } from '@/elevation/elevation';
import { trackId } from '@/routing/gpx';
import type { PolylineRoute } from '@/ride-engine/route';
import { LoadController, type LoadMode, type LoadTarget } from '@/trainer/load-controller';
import { MockTrainerDevice } from '@/trainer/mock-device';
import { riderSettings, bounded } from '@/rider/settings';
import type { TrainerDevice, ConnectionStatus, Unsubscribe, TrainerCapabilities, TrainerTelemetry, SimulationParams } from '@/trainer/types';
import { pluginRegistry } from '@/trainer/plugins';
import type { SensorHandle } from '@/trainer/sensors/types';
import type { RouteDescriptor } from '@/player/demo-routes';
import { ActivityRecorder } from '@/recording/recorder';
import { elevationGainLoss } from '@/models/activity-stats';
import { getRepository, generateId } from '@/models/repository';
import { useRiderStore } from '@/rider/rider-store';
import { routeBetween } from '@/routing/geocode';
import { recordEffortsForRide, seedSegments, timeAtDistance, saveSegment, segmentsForRoute } from '@/segments/segment-store';
import type { SegmentDef } from '@/segments/models';
import { refreshBadges } from '@/models/badges';
import { startTicker, type Ticker } from '@/lib/ticker';
import { ScreenWakeLock } from '@/lib/wake-lock';
import { clampGear, DEFAULT_GEAR } from '@/ride-engine/virtual-shifting';
import { debug } from '@/debug/logger';
import type { Activity, ActivityContext, RideMode, StoredRoute } from '@/models/types';

const TICK_MS = 100; // 10 Hz physics
const SAMPLE_MS = 1000; // 1 Hz recording

const INITIAL_STATE: RideState = {
  status: 'idle',
  elapsedMs: 0,
  movingTimeMs: 0,
  autoPaused: false,
  distanceM: 0,
  position: { lat: 0, lon: 0 },
  speedKmh: 0,
  gradePercent: 0,
  powerW: 0,
  avgPowerW: 0,
  cadenceRpm: undefined,
  laps: 0,
};

interface RouteMeta {
  name: string;
  location?: string;
  loop: boolean;
  source: StoredRoute['source'];
  mode: RideMode;
  routeId?: string;
  terrain?: ActivityContext['terrain'];
}

interface ConnectedSensor {
  handle: SensorHandle;
  unsubData: Unsubscribe;
  unsubStatus: Unsubscribe;
  cadence?: { value: number; at: number };
  heartRate?: { value: number; at: number };
  powerSource?: ManualPowerSource;
}

interface Controller {
  engine: RideEngineImpl;
  arbiter: PriorityPowerArbiter;
  device: TrainerDevice | null;
  trainerSource: TrainerPowerSource | null;
  sensors: Map<string, ConnectedSensor>;
  loads: LoadController | null;
  sim: SimulationParams | null;
  hadPower: boolean;
  noticeUnsub?: Unsubscribe;
  workoutName: string | null;
  route: PolylineRoute | null;
  recorder: ActivityRecorder;
  ticker: Ticker | null;
  wakeLock: ScreenWakeLock;
  unsubs: Unsubscribe[];
  deviceStatusUnsub: Unsubscribe | null;
  trainerTelemetryUnsub: Unsubscribe | null;
  startedAtISO: string;
  activityId: string;
  simulated: boolean;
  deviceIds: string[];
  meta: RouteMeta | null;
  /** Virtual-shifting throttle state. */
}

let ctl: Controller | null = null;

export interface SensorInfo {
  id: string;
  name: string;
  kind: 'power-meter' | 'heart-rate' | 'cadence-speed';
  status: ConnectionStatus;
  power?: number;
  cadence?: number;
  heartRate?: number;
}

export interface RideStore {
  rideState: RideState;
  rider: RiderProfile;
  ftpWatts: number;
  mode: LoadMode;
  manualPowerW: number;
  manualResistance: number;
  appliedLoad: LoadTarget | null;
  workoutName: string | null;
  workoutTargetW: number | null;
  demoPowerW: number | null;
  connectingPlugin: string | null;
  deviceMessage: string | null;
  trainerName: string | null;
  connection: ConnectionStatus;
  activeSourceId: string | null;
  lastSimGrade: number | null;
  sensors: SensorInfo[];
  trainerCaps: TrainerCapabilities | null;
  trainerTelemetry: TrainerTelemetry | null;

  course: RouteDescriptor | null;
  routeName: string | null;
  routeNotice: string | null;
  library: StoredRoute[];
  saveCourse: () => void;
  deleteCourse: (id: string) => void;
  routeLocation: string | null;
  /** Demo route id of the loaded route (null for free rides) — PR ghost key. */
  routeId: string | null;
  segments: SegmentDef[];
  createSegment: (name: string, startM: number, endM: number) => void;
  routeCoords: Array<[number, number]>;
  /** Downsampled [distanceM, elevationM] pairs for the live profile widget. */
  routeProfile: Array<[number, number]>;
  routeLoop: boolean;
  totalDistanceM: number;
  elevationGainM: number;
  loadingRoute: boolean;
  routeError: string | null;

  useMock: boolean;
  useElevationNetwork: boolean;

  // virtual shifting (Zwift Cog-style ERG gear emulation)
  virtualShifting: boolean;
  virtualGear: number;
  virtualTargetW: number;
  /** True while another feature (workout player) owns ERG — SIM is suppressed. */
  externalErgActive: boolean;

  // calibration
  calibrating: boolean;
  calibrationMessage: string | null;

  // recording
  recordedSamples: number;
  lastSavedActivityId: string | null;
  lastActivity: Activity | null;
  raceResult: Activity['raceResult'];
  saveError: string | null;
  saveWarning: string | null;
  saving: boolean;

  // destination planning
  planning: boolean;
  planError: string | null;
  lastRouted: boolean | null;

  // actions
  init: () => void;
  loadRoute: (desc: RouteDescriptor) => Promise<void>;
  loadRoad: (id: string) => Promise<boolean>;
  planDestinationRide: (
    start: GeoPoint,
    end: GeoPoint,
    meta?: { name?: string; location?: string },
  ) => Promise<void>;
  connectTrainer: () => Promise<void>;
  connectPlugin: (pluginId: string) => Promise<void>;
  connectSensor: (pluginId: string) => Promise<void>;
  disconnectSensor: (sensorId: string) => Promise<void>;
  disconnectTrainer: () => Promise<void>;
  setResistance: (level: number) => void;
  setTargetPower: (watts: number) => void;
  setVirtualShifting: (on: boolean) => void;
  setMode: (mode: LoadMode) => void;
  setWorkout: (name: string | null, watts: number | null) => void;
  setFtp: (ftpWatts: number) => void;
  setDemoPower: (watts: number | null) => void;
  shiftUp: () => void;
  shiftDown: () => void;
  calibrate: () => Promise<void>;
  start: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  saveActivity: () => Promise<string | null>;
  setRider: (patch: Partial<RiderProfile>) => void;
  setUseMock: (v: boolean) => void;
  setUseElevationNetwork: (v: boolean) => void;
}

export const useRideStore = create<RideStore>((set, get) => {
  function ensureController(): Controller {
    if (ctl) return ctl;
    const engine = new RideEngineImpl();
    const arbiter = new PriorityPowerArbiter({ smoothingTauMs: 1000 });
    engine.attachPowerArbiter(arbiter);

    const c: Controller = {
      engine,
      arbiter,
      device: null,
      trainerSource: null,
      sensors: new Map(),
      route: null,
      recorder: new ActivityRecorder(SAMPLE_MS),
      ticker: null,
      wakeLock: new ScreenWakeLock(),
      unsubs: [],
      deviceStatusUnsub: null,
      trainerTelemetryUnsub: null,
      startedAtISO: new Date().toISOString(),
      activityId: '',
      simulated: false,
      deviceIds: [],
      meta: null,
      loads: null,
      sim: null,
      hadPower: false,
      workoutName: null,
    };

    c.unsubs.push(
      engine.onState((s) => {
        // Record telemetry at 1 Hz while riding.
        if (s.status !== 'idle' && c.route) {
          const recorded = c.recorder.record({
            t: s.elapsedMs,
            movingTimeMs: s.movingTimeMs,
            watts: Math.round(s.powerW),
            km: totalRideDistance(s, c.route.totalDistanceM) / 1000,
            speedKmh: s.speedKmh,
            velocityMps: s.speedKmh / 3.6,
            cadenceRpm: s.cadenceRpm,
            heartRateBpm: s.heartRateBpm,
            gradePercent: s.gradePercent,
            elevationM: c.route.elevationAt(s.distanceM),
            position: s.position,
          }, s.status === 'finished' || s.status === 'paused');
          if (recorded) set({ recordedSamples: c.recorder.count });
        }

        set({ rideState: s, activeSourceId: c.arbiter.activeSourceId(Date.now()) });

        // Subscribers resolve workout steps first. An automatic finish or
        // emergency pause can synchronously publish a newer state.
        if (get().rideState !== s) return;
        const active = get().activeSourceId;
        if (active) c.hadPower = true;
        if (s.status !== 'riding' || s.autoPaused || !active) void c.loads?.release();
        else c.loads?.update(s, get(), c.sim, Date.now());

        if (s.status === 'finished') {
          stopLoop();
          debug.info('engine', 'Ride finished — auto-saving activity');
          // Auto-save the completed ride.
          void get().saveActivity();
        } else if (c.recorder.full && s.status === 'riding') {
          get().pause();
          set({ saveWarning: 'Recording limit reached. Finish and save this ride to start another.' });
        }
      }),
    );

    c.unsubs.push(
      engine.onSimulation((p) => { c.sim = p; }),
    );

    updateSensorProviders(c);
    ctl = c;
    return c;
  }

  function startLoop(): void {
    const c = ensureController();
    if (c.ticker) return;
    // Worker-backed ticker: keeps 10 Hz physics + SIM updates alive even if the
    // tab is backgrounded (main-thread timers get throttled, workers don't).
    // dt is measured (not nominal) so under-delivered ticks don't slow ride
    // time; the engine clamps each step to protect against stalls.
    const started = Date.now();
    let lastTickAt = 0;
    c.ticker = startTicker(TICK_MS, () => {
      const now = Date.now();
      const dt = lastTickAt === 0 ? TICK_MS : now - lastTickAt;
      lastTickAt = now;
      if ((c.hadPower || now - started >= 10000) && !c.arbiter.activeSourceId(now) && c.engine.getState().status === 'riding') {
        get().pause();
        set({ activeSourceId: null, deviceMessage: c.hadPower
          ? 'Power signal lost. Check the sensor and resume when it reconnects.'
          : 'No power readings received. Check the trainer or pair a power meter before resuming.' });
        return;
      }
      c.engine.tick(dt);
    });
    void c.wakeLock.acquire();
  }

  function stopLoop(): void {
    if (ctl?.ticker) {
      ctl.ticker.stop();
      ctl.ticker = null;
    }
    if (ctl?.device instanceof MockTrainerDevice) ctl.device.stopAuto();
    void ctl?.wakeLock.release();
  }

  let savingRide: Promise<string | null> | null = null;
  let loadId = 0;
  let loadAbort: AbortController | null = null;
  function beginRoute() {
    loadAbort?.abort();
    loadAbort = new AbortController();
    return { request: ++loadId, signal: loadAbort.signal };
  }

  function snapshot(c: Controller): Activity | null {
    if (!c.recorder.hasData() || !c.meta || !c.route) return null;
    const user = useRiderStore.getState().user;
    const profile = getRepository(user.id).getProfile();
    const lengthM = c.route.totalDistanceM;
    const firstLapMs = timeAtDistance(c.recorder.getSamples(), lengthM);
    return c.recorder.build({
      id: c.activityId,
      userId: user.id,
      title: c.meta.name,
      mode: c.workoutName ? 'workout' : c.meta.mode,
      workoutName: c.workoutName ?? undefined,
      raceResult: get().raceResult,
      startedAt: c.startedAtISO,
      routeCoords: c.recorder.getSamples().map(({ position }) => [position.lon, position.lat]),
      routeName: c.meta.name,
      location: c.meta.location,
      routeId: c.meta.routeId,
      deviceIds: c.deviceIds,
      ftpWatts: profile?.ftpWatts ?? get().ftpWatts,
      riderWeightKg: get().rider.riderWeightKg,
      simulated: c.simulated,
      completed: firstLapMs !== undefined,
      firstLapMs,
      laps: c.engine.getState().laps + Number(c.route.loop && c.engine.getState().status === 'finished'),
      routeDistanceM: lengthM,
      terrain: c.meta.terrain,
    });
  }

  async function persistActivity(activity: Activity): Promise<string | null> {
    const user = useRiderStore.getState().user;
    try {
      await getRepository(activity.userId).saveActivity(activity);
    } catch (e) {
      set({ saveError: e instanceof Error ? e.message : 'Could not save activity.' });
      return null;
    }
    // Never read the mutable controller after awaiting storage. A saved
    // activity and its segment results must come from the same snapshot.
    try {
      if (activity.routeId) {
        recordEffortsForRide(activity.routeId, activity.samples, {
          userId: activity.userId,
          userName: user.name,
          activityId: activity.id,
          date: activity.startedAt,
          simulated: activity.simulated,
          lapLengthM: activity.laps ? activity.routeDistanceM : undefined,
        });
      }
      refreshBadges(activity.userId, user.name);
    } catch (error) {
      debug.warn('store', 'Ride saved with incomplete local results', error);
      set({ saveWarning: 'Ride saved. Some local results could not be updated.' });
    }
    set({ lastSavedActivityId: activity.id });
    return activity.id;
  }

  async function buildAndLoad(input: RouteDescriptor): Promise<void> {
    const c = ensureController();
    if (get().saving || get().rideState.status !== 'idle') return;
    const { request, signal } = beginRoute();
    const desc = { ...input };
    const source = desc.source ?? 'demo';
    const meta: RouteMeta = {
      name: desc.name, location: desc.location, loop: desc.loop, source,
      mode: source === 'destination-search' ? 'free-ride' : 'route',
      routeId: desc.id,
      terrain: desc.terrain ?? (desc.elevations ? 'bundled' : 'flat'),
    };
    set({ loadingRoute: true, planning: false, routeError: null, routeNotice: null, planError: null });
    stopLoop();
    try {
      // Only a new online route opts in to coordinate sharing. Local GPX
      // tracks and saved rides never go to an elevation service on load.
      if (source === 'destination-search' && !desc.terrain && get().useElevationNetwork) {
        try {
          desc.elevations = await onlineProfile(desc.points, signal);
          meta.terrain = 'network';
        } catch {
          if (signal.aborted) return;
          set({ routeNotice: 'Elevation lookup failed. This route will ride flat.' });
        }
      }
      if (request !== loadId) return;
      desc.terrain = meta.terrain;
      if (source === 'destination-search' && !input.terrain) {
        desc.id = trackId(desc.points, desc.elevations);
        meta.routeId = desc.id;
      }
      const base = routeFromTrack(desc.points, desc.elevations, desc.loop);
      const route = get().workoutName && !base.loop ? outAndBack(base) : base;
      if ((source !== 'demo' || roadById.has(desc.id)) && segmentsForRoute(desc.id).length === 0) {
        try {
          saveSegment({
            id: 'course-' + desc.id, name: desc.name, routeId: desc.id, routeName: desc.name,
            startM: 0, endM: base.totalDistanceM, distanceM: base.totalDistanceM,
            category: desc.type === 'Climb' ? 'climb' : base.totalDistanceM < 1500 ? 'sprint' : 'rolling',
          });
        } catch {
          set({ routeNotice: 'Storage unavailable. This route cannot retain segment results.' });
        }
      }
      c.route = route;
      c.meta = meta;
      c.recorder.reset();
      c.engine.setRider(get().rider);
      c.engine.loadRoute(route);

      const { gain } = elevationGainLoss(route.vertices.map((v) => v.elevationM));

      // Downsample the profile for the live elevation widget (≤ 240 points).
      const stride = Math.max(1, Math.ceil(route.vertices.length / 240));
      const routeProfile: Array<[number, number]> = [];
      for (let i = 0; i < route.vertices.length; i += stride) {
        routeProfile.push([route.vertices[i].distanceM, route.vertices[i].elevationM]);
      }
      const lastV = route.vertices[route.vertices.length - 1];
      if (routeProfile[routeProfile.length - 1][0] !== lastV.distanceM) {
        routeProfile.push([lastV.distanceM, lastV.elevationM]);
      }

      set({
        course: desc,
        routeName: meta.name,
        routeLocation: meta.location ?? null,
        routeId: meta.routeId ?? null,
        segments: segmentsForRoute(desc.id),
        routeCoords: route.vertices.map((v) => [v.lon, v.lat] as [number, number]),
        routeProfile,
        routeLoop: route.loop,
        totalDistanceM: route.totalDistanceM,
        elevationGainM: gain,
        loadingRoute: false,
        recordedSamples: 0,
        lastSavedActivityId: null,
      });
    } catch (e) {
      if (request !== loadId) return;
      set({ loadingRoute: false, routeError: e instanceof Error ? e.message : 'Failed to load route' });
    }
  }

  function updateSensorProviders(c: Controller): void {
    function fresh(key: 'cadence' | 'heartRate') {
      const now = Date.now();
      let last: { value: number; at: number } | undefined;
      for (const sensor of c.sensors.values()) {
        const sample = sensor[key];
        if (sensor.handle.status !== 'connected' || !sample || now - sample.at > STALE_MS || sample.at > now) continue;
        if (!last || sample.at >= last.at) last = sample;
      }
      return last?.value;
    }
    c.engine.setCadenceProvider(() => fresh('cadence') ?? c.trainerSource?.freshCadence(Date.now()));
    c.engine.setHeartRateProvider(() => fresh('heartRate') ?? c.trainerSource?.freshHeartRate(Date.now()));
  }

  function sensorList(c: Controller): SensorInfo[] {
    return Array.from(c.sensors.values()).map(s => ({
      id: s.handle.id, name: s.handle.name, kind: s.handle.kind, status: s.handle.status,
      power: s.powerSource?.latest()?.watts, cadence: s.cadence?.value, heartRate: s.heartRate?.value,
    }));
  }

  function wireSensor(c: Controller, sensor: SensorHandle): void {
    const powerSource = sensor.kind === 'power-meter' ? new ManualPowerSource('meter-' + sensor.id, 'power-meter') : undefined;
    if (powerSource) c.arbiter.register(powerSource);
    const entry: ConnectedSensor = {
      handle: sensor, powerSource,
      unsubData: sensor.onData(r => {
        if (powerSource && r.power !== undefined) powerSource.push(r.power, r.timestamp);
        if (r.cadenceRpm != null && r.cadenceRpm >= 0 && r.cadenceRpm <= 250) entry.cadence = { value: r.cadenceRpm, at: r.timestamp };
        if (r.heartRateBpm && r.heartRateBpm > 0 && r.heartRateBpm <= 250) entry.heartRate = { value: r.heartRateBpm, at: r.timestamp };
        set({ sensors: sensorList(c) });
      }),
      unsubStatus: sensor.onStatus(status => {
        if (status !== 'connected') {
          powerSource?.clear();
          entry.heartRate = entry.cadence = undefined;
        }
        set({ sensors: sensorList(c) });
      }),
    };
    c.sensors.set(sensor.id, entry);
    if (!c.deviceIds.includes(sensor.id)) c.deviceIds.push(sensor.id);
  }

  function bindTrainer(c: Controller, device: TrainerDevice) {
    c.device = device;
    const source = new TrainerPowerSource(device);
    c.trainerSource = source;
    c.arbiter.register(source);
    if (!c.deviceIds.includes(device.id)) c.deviceIds.push(device.id);
    c.loads = new LoadController(device, target => {
      if (c.device !== device) return;
      set({
        appliedLoad: target,
        lastSimGrade: target?.kind === 'sim' ? target.value : null,
        virtualTargetW: get().virtualShifting && target?.kind === 'erg' ? target.value : 0,
      });
    }, error => {
      if (c.device !== device) return;
      if (get().rideState.status === 'riding') get().pause();
      set({ deviceMessage: error.message || 'Trainer command failed.' });
    });
    c.deviceStatusUnsub = device.onStatus(status => {
      if (status !== 'connected') {
        source.clear();
        if (get().rideState.status === 'riding') get().pause();
      }
      set({
        connection: status,
        trainerCaps: { ...device.capabilities },
        trainerTelemetry: null,
        deviceMessage: device.controlIssue ?? (status === 'reconnecting' ? 'Trainer disconnected. Reconnecting…'
          : status === 'connected' ? 'Trainer reconnected. Resume when ready.' : 'Trainer disconnected.'),
      });
    });
    c.noticeUnsub = device.onNotice?.(notice => {
      if (notice.kind === 'calibration') { set({ calibrationMessage: notice.message }); return; }
      if (get().rideState.status === 'riding' && notice.kind !== 'warning') get().pause();
      set({ deviceMessage: notice.message, trainerCaps: { ...device.capabilities } });
    });
    c.trainerTelemetryUnsub = device.onTelemetry(t => {
      const prev = get().trainerTelemetry;
      set({
        trainerTelemetry: {
          ...prev, ...t, power: t.power ?? prev?.power,
          cadence: source.freshCadence(t.timestamp), heartRateBpm: source.freshHeartRate(t.timestamp),
          speed: t.speed ?? prev?.speed,
        },
      });
    });
    set({
      connection: device.status, trainerCaps: { ...device.capabilities }, trainerName: device.name,
      deviceMessage: device.controlIssue ?? null, useMock: device.transport === 'mock',
    });
    if (device instanceof MockTrainerDevice) device.setDemoPower(get().demoPowerW);
  }

  async function teardownTrainer(c: Controller): Promise<void> {
    c.deviceStatusUnsub?.();
    c.deviceStatusUnsub = null;
    c.trainerTelemetryUnsub?.();
    c.trainerTelemetryUnsub = null;
    c.noticeUnsub?.();
    c.noticeUnsub = undefined;
    if (c.trainerSource) {
      c.arbiter.unregister(c.trainerSource.id);
      c.trainerSource.dispose();
      c.trainerSource = null;
    }
    const device = c.device;
    const loads = c.loads;
    c.device = null;
    c.loads = null;
    if (device) {
      try {
        await loads?.release();
        await device.disconnect();
      } catch {
        set({ deviceMessage: 'Trainer disconnect was not confirmed. Check the trainer.' });
      }
    }
    set({
      trainerCaps: null, trainerTelemetry: null, trainerName: null, appliedLoad: null, lastSimGrade: null,
      virtualTargetW: 0, mode: 'road', virtualShifting: false, calibrationMessage: null,
    });
  }

  return {
    rideState: INITIAL_STATE,
    rider: { ...DEFAULT_RIDER },
    ftpWatts: 220,
    mode: 'road',
    manualPowerW: 150,
    manualResistance: 10,
    appliedLoad: null,
    workoutName: null,
    workoutTargetW: null,
    demoPowerW: null,
    connectingPlugin: null,
    deviceMessage: null,
    trainerName: null,
    connection: 'idle',
    activeSourceId: null,
    lastSimGrade: null,
    sensors: [],
    trainerCaps: null,
    trainerTelemetry: null,

    course: null,
    routeNotice: null,
    library: [],
    routeName: null,
    routeLocation: null,
    routeId: null,
    segments: [],
    routeCoords: [],
    routeProfile: [],
    routeLoop: false,
    totalDistanceM: 0,
    elevationGainM: 0,
    loadingRoute: false,
    routeError: null,

    useMock: true,
    useElevationNetwork: false,

    virtualShifting: false,
    virtualGear: DEFAULT_GEAR,
    virtualTargetW: 0,
    externalErgActive: false,

    calibrating: false,
    calibrationMessage: null,

    recordedSamples: 0,
    lastSavedActivityId: null,
    lastActivity: null,
    raceResult: undefined,
    saveError: null,
    saveWarning: null,
    saving: false,

    planning: false,
    planError: null,
    lastRouted: null,

    init() {
      const c = ensureController();
      seedSegments();
      set({ library: getRepository(useRiderStore.getState().user.id).listRoutes() });
      // Sync rider physics profile from the local rider's stored profile.
      const user = useRiderStore.getState().user;
      {
        const profile = getRepository(user.id).getProfile();
        if (profile) {
          const rider = riderSettings(profile);
          set({ rider, ftpWatts: Math.round(bounded(profile.ftpWatts, 50, 650, 220)) });
        }
      }
      c.engine.setRider(get().rider);
    },

    loadRoute: buildAndLoad,

    async loadRoad(id) {
      if (get().saving || get().rideState.status !== 'idle') return false;
      const { signal } = beginRoute();
      set({ loadingRoute: true, planning: false, routeError: null, routeNotice: null });
      try {
        const route = await readRoad(id);
        if (signal.aborted) return false;
        await buildAndLoad(route);
        return !get().routeError && get().routeId === id;
      } catch {
        if (!signal.aborted) set({ loadingRoute: false, routeError: 'Could not open this road. Try again.' });
        return false;
      }
    },

    createSegment(label, startM, endM) {
      const { course, totalDistanceM, rideState, workoutName } = get();
      const name = label.trim().slice(0, 60);
      if (!course || rideState.status !== 'idle' || workoutName) throw Error('Choose a course before creating a segment.');
      if (!name || !Number.isInteger(startM) || !Number.isInteger(endM) || startM < 0 ||
          endM > totalDistanceM || endM - startM < 20) {
        throw Error('Enter a name and a distance of at least 20 metres within this course.');
      }
      const existing = segmentsForRoute(course.id);
      if (existing.some(seg => Math.abs(seg.startM - startM) < 1 && Math.abs(seg.endM - endM) < 1)) {
        throw Error('These boundaries already have a segment.');
      }
      const distanceM = endM - startM;
      const gain = terrainAt(endM).elevationM - terrainAt(startM).elevationM;
      saveSegment({
        id: generateId('segment'), routeId: course.id, routeName: course.name, name, startM, endM, distanceM,
        category: gain / distanceM >= 0.03 ? 'climb' : distanceM <= 1500 ? 'sprint' : 'rolling',
      });
      set({ segments: segmentsForRoute(course.id) });
    },

    saveCourse() {
      const { course, totalDistanceM, elevationGainM } = get();
      if (!course) return;
      const repo = getRepository(useRiderStore.getState().user.id);
      try {
        repo.saveRoute({
          id: course.id, name: course.name, location: course.location, loop: course.loop,
          points: course.points, elevations: course.elevations, terrain: course.terrain,
          source: course.source ?? 'demo', itinerary: course.itinerary,
          distanceM: get().workoutName && !course.loop ? totalDistanceM / 2 : totalDistanceM,
          elevationGainM: get().workoutName && !course.loop
            ? elevationGainLoss(routeFromTrack(course.points, course.elevations).vertices.map(v => v.elevationM)).gain
            : elevationGainM,
          createdAt: new Date().toISOString(),
        });
        set({ library: repo.listRoutes(), routeError: null });
      } catch (error) {
        set({ routeError: error instanceof Error ? error.message : 'Could not save this route.' });
      }
    },

    deleteCourse(id) {
      const repo = getRepository(useRiderStore.getState().user.id);
      try {
        repo.deleteRoute(id);
        set({ library: repo.listRoutes(), routeError: null });
      } catch (error) {
        set({ routeError: error instanceof Error ? error.message : 'Could not remove this route.' });
      }
    },

    async planDestinationRide(start, end, meta) {
      if (get().saving || get().rideState.status !== 'idle') return;
      const { request, signal } = beginRoute();
      set({ planning: true, loadingRoute: false, planError: null, routeError: null, lastRouted: null });
      try {
        const path = await routeBetween(start, end, signal);
        if (request !== loadId) return;
        if (!path.routed) {
          set({ lastRouted: false });
          throw new Error('No cycling route found. Try closer places, a bundled course or a GPX file.');
        }
        set({ lastRouted: true });
        await buildAndLoad({
          id: trackId(path.points), points: path.points,
          name: meta?.name ?? 'Free ride', location: meta?.location ?? 'Planned route',
          loop: false, source: 'destination-search',
        });
      } catch (e) {
        if (request !== loadId) return;
        set({ planning: false, planError: e instanceof Error ? e.message : 'Could not plan route' });
      }
    },

    async connectTrainer() {
      await get().connectPlugin(get().useMock ? 'mock-trainer' : 'ftms-trainer');
    },

    async connectPlugin(pluginId) {
      const c = ensureController();
      if (get().connectingPlugin || get().calibrating || get().saving || get().rideState.status === 'riding') return;
      const plugin = pluginRegistry.get(pluginId);
      if (!plugin) { set({ deviceMessage: 'Unknown device plugin.' }); return; }
      const power = plugin.kind === 'trainer' || plugin.kind === 'power-meter';
      const demo = plugin.protocol === 'mock';
      if (power && get().rideState.status !== 'idle' && demo !== c.simulated) {
        set({ deviceMessage: 'Finish this ride before changing between demo and measured power.' });
        return;
      }
      if (power && !demo && get().useMock) set({ useMock: false, mode: 'road', virtualShifting: false, virtualTargetW: 0 });
      if (!plugin.isAvailable()) {
        set({ deviceMessage: plugin.unavailableReason() ?? 'Device unavailable in this browser.' });
        if (c.device?.transport === 'mock' && power && !demo) await get().disconnectTrainer();
        return;
      }
      if (plugin.kind === 'trainer' && c.device && c.device.transport !== 'mock' && c.device.status === 'connected') {
        set({ deviceMessage: 'Disconnect the paired trainer before pairing another.' });
        return;
      }
      set({ connectingPlugin: pluginId, deviceMessage: null, routeError: null });
      try {
        // Keep requestDevice in the original click's user-activation window.
        const handle = await plugin.connect();
        if (handle.type === 'trainer') {
          if (c.device) await teardownTrainer(c);
          if (demo) {
            for (const [id, sensor] of c.sensors) {
              if (sensor.powerSource) await get().disconnectSensor(id);
            }
          }
          bindTrainer(c, handle.device);
        } else {
          if (power && c.device?.transport === 'mock') await get().disconnectTrainer();
          const previous = c.sensors.get(handle.sensor.id);
          if (previous) {
            previous.unsubData();
            previous.unsubStatus();
            if (previous.powerSource) c.arbiter.unregister(previous.powerSource.id);
          }
          wireSensor(c, handle.sensor);
          set({ sensors: sensorList(c) });
        }
      } catch (error) {
        if (power && !demo && c.device?.transport === 'mock') await get().disconnectTrainer();
        const msg = error instanceof Error && error.name === 'NotFoundError' ? 'Pairing cancelled.'
          : error instanceof Error ? error.message : 'Device connection failed.';
        set({ deviceMessage: msg, connection: c.device?.status ?? (plugin.kind === 'trainer' ? 'failed' : 'idle') });
        debug.warn('plugin', msg);
      } finally {
        set({ connectingPlugin: null });
      }
    },

    async connectSensor(pluginId) {
      await get().connectPlugin(pluginId);
    },

    async disconnectSensor(sensorId) {
      const c = ctl;
      const entry = c?.sensors.get(sensorId);
      if (!c || !entry) return;
      entry.unsubData();
      entry.unsubStatus();
      if (entry.powerSource) c.arbiter.unregister(entry.powerSource.id);
      c.sensors.delete(sensorId);
      set({ sensors: sensorList(c) });
      try {
        await entry.handle.disconnect();
      } catch {
        set({ deviceMessage: 'Could not confirm sensor disconnect.' });
      }
    },

    async disconnectTrainer() {
      const c = ctl;
      if (!c?.device) return;
      if (get().rideState.status === 'riding') get().pause();
      set({ connection: 'disconnecting', deviceMessage: null });
      await teardownTrainer(c);
      set({ connection: 'idle', activeSourceId: null });
    },

    setResistance(level) {
      const range = get().trainerCaps?.resistanceRange ?? { min: 0, max: 100 };
      set({ manualResistance: bounded(level, range.min, range.max, get().manualResistance) });
      get().setMode('resistance');
    },

    setTargetPower(watts) {
      set({ manualPowerW: Math.round(bounded(watts, 0, 1500, get().manualPowerW)) });
      get().setMode('power');
    },

    setVirtualShifting(on) {
      get().setMode(on ? 'virtual' : 'road');
    },

    setMode(mode) {
      const { trainerCaps, workoutName, useMock } = get();
      if (workoutName || (mode === 'resistance' && !trainerCaps?.resistance) ||
        ((mode === 'power' || mode === 'virtual') && !useMock && !trainerCaps?.erg)) return;
      set({ mode, virtualShifting: mode === 'virtual', virtualTargetW: 0 });
    },

    setWorkout(name, watts) {
      if (name === get().workoutName && watts === get().workoutTargetW) return;
      const changed = Boolean(name) !== Boolean(get().workoutName);
      set({
        workoutName: name, workoutTargetW: watts, externalErgActive: watts != null,
        virtualShifting: false, virtualTargetW: 0, mode: 'road',
      });
      const course = get().course;
      if (changed && course && !course.loop && get().rideState.status === 'idle') void buildAndLoad(course);
    },

    setFtp(value) {
      const ftpWatts = Math.round(bounded(value, 50, 650, get().ftpWatts));
      set({ ftpWatts });
      const repo = getRepository(useRiderStore.getState().user.id);
      const profile = repo.getProfile();
      if (profile) repo.saveProfile({ ...profile, ftpWatts });
    },

    setDemoPower(watts) {
      const value = watts == null ? null : Math.round(bounded(watts, 0, 900, 200));
      set({ demoPowerW: value });
      if (ctl?.device instanceof MockTrainerDevice) ctl.device.setDemoPower(value);
    },

    shiftUp() {
      set({ virtualGear: clampGear(get().virtualGear + 1) });
      debug.info('sim', `Shift up → gear ${get().virtualGear}`);
    },

    shiftDown() {
      set({ virtualGear: clampGear(get().virtualGear - 1) });
      debug.info('sim', `Shift down → gear ${get().virtualGear}`);
    },

    async calibrate() {
      const c = ctl;
      if (get().calibrating || get().rideState.status !== 'idle' || get().connectingPlugin) return;
      if (!c?.device?.calibrate || c.device.capabilities.spinDown === false || !c.device.capabilities.controllable) {
        set({ calibrationMessage: 'This trainer does not support app-driven calibration.' });
        return;
      }
      set({ calibrating: true, calibrationMessage: 'Spindown started — pedal up to speed, then stop pedaling.' });
      try {
        const res = await c.device.calibrate();
        set({
          calibrating: false,
          calibrationMessage: res.success
            ? `Calibration OK${res.spindownTimeMs ? ` (${(res.spindownTimeMs / 1000).toFixed(1)} s)` : ''}.`
            : 'Calibration failed or timed out — check the trainer and retry.',
        });
      } catch (e) {
        set({
          calibrating: false,
          calibrationMessage: e instanceof Error ? e.message : 'Calibration error',
        });
      }
    },

    async start() {
      const c = ensureController();
      if (!c.route || get().loadingRoute || get().planning || get().saving || get().connectingPlugin ||
          get().calibrating || get().rideState.status !== 'idle') return;
      if (get().useMock && c.device?.transport !== 'mock') await get().connectPlugin('mock-trainer');
      const powerMeter = get().sensors.some(s => s.kind === 'power-meter' && s.status === 'connected');
      const usable = c.device?.status === 'connected' && (c.device.transport === 'mock') === get().useMock;
      if (!usable && !powerMeter) {
        set({ routeError: 'Pair a trainer or power meter, or choose Demo power.' });
        return;
      }
      if (get().rideState.status !== 'idle' || get().loadingRoute) return;
      c.sim = null;
      c.hadPower = false;
      c.workoutName = get().workoutName;
      if (c.device instanceof MockTrainerDevice) {
        c.device.startAuto();
        c.device.setDemoPower(get().demoPowerW);
      }
      c.activityId = generateId('act');
      c.simulated = c.device?.transport === 'mock';
      c.deviceIds = [...(c.device ? [c.device.id] : []), ...c.sensors.keys()];
      // Reset engine motion/position so a restart after 'finished' rides fresh.
      c.engine.reset();
      c.recorder.reset();
      c.startedAtISO = new Date().toISOString();
      set({ recordedSamples: 0, lastSavedActivityId: null, lastActivity: null, raceResult: undefined, saveError: null, saveWarning: null, routeError: null });
      c.engine.start();
      if (c.engine.getState().status === 'riding') startLoop();
    },

    pause() {
      ctl?.engine.pause();
      stopLoop();
    },

    resume() {
      if (!ctl || get().saving || get().lastSavedActivityId || ctl.recorder.full || get().rideState.status !== 'paused') return;
      if (get().connectingPlugin || (ctl.device && ctl.device.status !== 'connected')) {
        set({ deviceMessage: 'Wait for the trainer to reconnect or disconnect it before resuming.' });
        return;
      }
      if (!ctl.device && !get().sensors.some(s => s.kind === 'power-meter' && s.status === 'connected')) {
        set({ deviceMessage: 'Reconnect a power source before resuming.' });
        return;
      }
      ctl.hadPower = false;
      if (ctl.device instanceof MockTrainerDevice) ctl.device.startAuto();
      set({ lastActivity: null, saveError: null, deviceMessage: ctl.device?.controlIssue ?? null });
      ctl.engine.resume();
      startLoop();
    },

    reset() {
      if (get().saving) return;
      stopLoop();
      const c = ensureController();
      c.engine.reset();
      c.recorder.reset();
      c.workoutName = null;
      c.hadPower = false;
      c.sim = null;
      if (c.device instanceof MockTrainerDevice) c.device.stopAuto();
      set({ recordedSamples: 0, lastSavedActivityId: null, lastActivity: null, raceResult: undefined, saveError: null, saveWarning: null });
    },

    saveActivity() {
      if (savingRide) return savingRide;
      if (get().lastSavedActivityId) return Promise.resolve(get().lastSavedActivityId);
      if (!ctl || get().rideState.status === 'idle') return Promise.resolve(null);
      if (get().rideState.status === 'riding') get().pause();
      const activity = get().lastActivity ?? snapshot(ctl);
      if (!activity) {
        set({ saveError: 'No samples recorded yet. Resume the ride or discard it.' });
        return Promise.resolve(null);
      }
      set({ lastActivity: activity, saving: true, saveError: null, saveWarning: null });
      savingRide = persistActivity(activity).finally(() => {
        savingRide = null;
        set({ saving: false });
      });
      return savingRide;
    },
    setRider(patch) {
      const rider = riderSettings(patch, get().rider);
      set({ rider });
      ctl?.engine.setRider(rider);
      // Persist to the profile too.
      const user = useRiderStore.getState().user;
      {
        const repo = getRepository(user.id);
        const profile = repo.getProfile();
        if (profile) {
          repo.saveProfile({
            ...profile,
            riderWeightKg: rider.riderWeightKg,
            bikeWeightKg: rider.bikeWeightKg,
            trainerDifficultyPercent: rider.trainerDifficultyPercent,
          });
        }
      }
    },

    setUseMock(v) {
      if (get().rideState.status !== 'idle' || get().connectingPlugin) return;
      if (get().calibrating || get().connection === 'disconnecting') return;
      if (v !== get().useMock) set({ mode: 'road', virtualShifting: false, virtualTargetW: 0 });
      set({ useMock: v, routeError: null, deviceMessage: null });
      if (ctl?.device && (ctl.device.transport === 'mock') !== v) void get().disconnectTrainer();
      if (v && ctl) for (const [id, sensor] of ctl.sensors) if (sensor.powerSource) void get().disconnectSensor(id);
    },

    setUseElevationNetwork(v) {
      set({ useElevationNetwork: v });
    },
  };
});


export function sessionTimeAt(distanceM: number) {
  if (!ctl?.route) return undefined;
  const samples = ctl.recorder.getSamples();
  const last = samples.at(-1);
  if (!last || distanceM <= last.km * 1000) return timeAtDistance(samples, distanceM);
  const state = ctl.engine.getState();
  const distance = totalRideDistance(state, ctl.route.totalDistanceM);
  if (distance < distanceM) return undefined;
  return last.t + (state.elapsedMs - last.t) * (distanceM - last.km * 1000) / (distance - last.km * 1000);
}

/** Exact distances of the resampled vertices, including partial ends and turnarounds. */
export function routeDistanceAt(index: number) {
  return ctl?.route?.vertices[index]?.distanceM ?? 0;
}

export function terrainAt(distanceM: number) {
  return {
    gradePercent: ctl?.route?.gradeAt(distanceM) ?? 0,
    elevationM: ctl?.route?.elevationAt(distanceM) ?? 0,
  };
}

/** Interpolated route position at a curvilinear distance (for race peer markers). */
export function routePositionAt(distanceM: number): GeoPoint | null {
  if (!ctl?.route) return null;
  return ctl.route.positionAt(distanceM);
}

/**
 * Wire (or clear) the engine's drafting provider. Set by the race store while
 * in a race; outside races the avatar rides with full CdA.
 */
export function setDraftFactorProvider(fn: (() => number) | undefined): void {
  ctl?.engine.setDraftFactorProvider(fn);
  ctl?.engine.setSingleLap(Boolean(fn));
}
