/**
 * Device compatibility catalog.
 *
 * OpenRide is protocol-first: any device speaking Bluetooth FTMS, ANT+, or FE-C
 * works — this catalog is guidance for the best experience per device, not an
 * allowlist. Data is a representative snapshot of the current smart-trainer
 * market (Wahoo, Garmin/Tacx, Elite, Zwift, Saris, JetBlack, Kinetic, Magene,
 * Van Rysel/Decathlon, Wattbike, Technogym, …) plus common sensors.
 *
 * Support levels: 'full' | 'partial' | 'none' | 'bridge'
 */

export type Support = 'full' | 'partial' | 'none' | 'bridge';

export type DeviceCategory =
  | 'direct-drive'
  | 'wheel-on'
  | 'smart-bike'
  | 'rollers'
  | 'power-meter'
  | 'heart-rate'
  | 'cadence-speed';

export interface DeviceEntry {
  id: string;
  brand: string;
  model: string;
  category: DeviceCategory;
  bleFtms: Support;
  antFec: Support;
  power: Support;
  cadence: Support;
  sim: Support;
  erg: Support;
  /** Target resistance-level control ("strength on the wheel"). Defaults to `erg` if omitted. */
  resistance?: Support;
  /** Broadcasts its own speed in Indoor Bike Data. */
  speedBroadcast?: boolean;
  /** Max simulated gradient (%) the unit reproduces, if applicable. */
  maxGrade?: number;
  /** Claimed power accuracy (± %). */
  accuracyPct?: number;
  /** Peak power (W), if published. */
  maxWatts?: number;
  notes?: string;
}

export const DEVICE_CATEGORIES: { id: DeviceCategory; label: string }[] = [
  { id: 'direct-drive', label: 'Direct-drive trainers' },
  { id: 'wheel-on', label: 'Wheel-on trainers' },
  { id: 'smart-bike', label: 'Smart bikes' },
  { id: 'rollers', label: 'Smart rollers' },
  { id: 'power-meter', label: 'Power meters' },
  { id: 'heart-rate', label: 'Heart-rate monitors' },
  { id: 'cadence-speed', label: 'Cadence / speed sensors' },
];

export const DEVICES: DeviceEntry[] = [
  // ---------------- Wahoo ----------------
  { id: 'wahoo-kickr-v6', brand: 'Wahoo', model: 'KICKR (v5/v6)', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 20, accuracyPct: 1, maxWatts: 2200, notes: 'WiFi on v6; prefer BLE for install-free connect.' },
  { id: 'wahoo-kickr-core', brand: 'Wahoo', model: 'KICKR CORE', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2, maxWatts: 1800 },
  { id: 'wahoo-kickr-move', brand: 'Wahoo', model: 'KICKR MOVE', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 20, accuracyPct: 1, maxWatts: 2200, notes: 'Fore/aft movement; control identical to KICKR.' },
  { id: 'wahoo-kickr-bike', brand: 'Wahoo', model: 'KICKR BIKE (Shift)', category: 'smart-bike', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 25, accuracyPct: 1, maxWatts: 2200, notes: 'Virtual shifting; incline tilt.' },
  { id: 'wahoo-kickr-snap', brand: 'Wahoo', model: 'KICKR SNAP', category: 'wheel-on', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'partial', erg: 'full', maxGrade: 12, accuracyPct: 3, maxWatts: 1500, notes: 'Wheel-on; calibrate for accuracy.' },

  // ---------------- Garmin / Tacx ----------------
  { id: 'tacx-neo-2t', brand: 'Garmin / Tacx', model: 'NEO 2T Smart', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 25, accuracyPct: 1, maxWatts: 2200, notes: 'Road-feel & descent simulation; no calibration needed.' },
  { id: 'tacx-neo-3m', brand: 'Garmin / Tacx', model: 'NEO 3M Smart', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 25, accuracyPct: 1, maxWatts: 2200, notes: 'Built-in motion plates.' },
  { id: 'tacx-flux-s', brand: 'Garmin / Tacx', model: 'FLUX S Smart', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 10, accuracyPct: 3, maxWatts: 1500 },
  { id: 'tacx-flux-2', brand: 'Garmin / Tacx', model: 'FLUX 2 Smart', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2.5, maxWatts: 2000 },
  { id: 'tacx-boost', brand: 'Garmin / Tacx', model: 'Boost', category: 'wheel-on', bleFtms: 'none', antFec: 'none', power: 'partial', cadence: 'none', sim: 'none', erg: 'none', notes: 'Non-smart; estimated power via speed curve only.' },

  // ---------------- Elite ----------------
  { id: 'elite-justo-2', brand: 'Elite', model: 'Justo 2', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 24, accuracyPct: 1, maxWatts: 2300 },
  { id: 'elite-direto-xr', brand: 'Elite', model: 'Direto XR', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 24, accuracyPct: 1.5, maxWatts: 2300 },
  { id: 'elite-suito-t', brand: 'Elite', model: 'Suito-T', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 15, accuracyPct: 2.5, maxWatts: 1900 },
  { id: 'elite-nero', brand: 'Elite', model: 'Nero (rollers)', category: 'rollers', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'partial', sim: 'full', erg: 'full', maxGrade: 5, accuracyPct: 3, notes: 'Interactive smart rollers.' },

  // ---------------- Zwift ----------------
  { id: 'zwift-hub-one', brand: 'Zwift', model: 'Hub One', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2.5, maxWatts: 1800, notes: 'Cog + virtual shifting.' },
  { id: 'zwift-hub', brand: 'Zwift', model: 'Hub', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2.5, maxWatts: 1800 },
  { id: 'zwift-ride', brand: 'Zwift', model: 'Ride (Frame + Hub)', category: 'smart-bike', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2.5, notes: 'Virtual shifting via Zwift Cog + Play.' },

  // ---------------- Saris ----------------
  { id: 'saris-h3', brand: 'Saris', model: 'H3', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 20, accuracyPct: 2, maxWatts: 2000 },
  { id: 'saris-m2', brand: 'Saris', model: 'M2', category: 'wheel-on', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'partial', sim: 'partial', erg: 'partial', maxGrade: 15, accuracyPct: 5, maxWatts: 1500 },

  // ---------------- JetBlack ----------------
  { id: 'jetblack-volt', brand: 'JetBlack', model: 'VOLT', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 16, accuracyPct: 2.5, maxWatts: 1800 },
  { id: 'jetblack-victory', brand: 'JetBlack', model: 'VICTORY', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 24, accuracyPct: 1, maxWatts: 2500, notes: 'Self-calibrating.' },

  // ---------------- Kinetic ----------------
  { id: 'kinetic-r1', brand: 'Kinetic', model: 'R1 Direct Drive', category: 'direct-drive', bleFtms: 'partial', antFec: 'partial', power: 'full', cadence: 'partial', sim: 'partial', erg: 'partial', maxGrade: 20, accuracyPct: 3, notes: 'Control depends on control-unit firmware.' },
  { id: 'kinetic-road-machine', brand: 'Kinetic', model: 'Road Machine Smart', category: 'wheel-on', bleFtms: 'partial', antFec: 'partial', power: 'full', cadence: 'partial', sim: 'partial', erg: 'partial', maxGrade: 10, accuracyPct: 5, notes: 'inRide sensor; estimated power.' },

  // ---------------- Magene ----------------
  { id: 'magene-t300', brand: 'Magene', model: 'T300', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 15, accuracyPct: 2, maxWatts: 1800 },
  { id: 'magene-gravat2', brand: 'Magene', model: 'Gravat 2', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 18, accuracyPct: 2, maxWatts: 2000 },

  // ---------------- Van Rysel / Decathlon ----------------
  { id: 'vanrysel-d900', brand: 'Van Rysel (Decathlon)', model: 'D900', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 20, accuracyPct: 1, maxWatts: 2200, notes: 'Rebadged high-end direct drive.' },
  { id: 'vanrysel-d100', brand: 'Van Rysel (Decathlon)', model: 'D100', category: 'wheel-on', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'partial', erg: 'partial', maxGrade: 6, accuracyPct: 5, maxWatts: 1300, notes: 'Entry-level; compressed gradients.' },

  // ---------------- Wattbike / Technogym / others ----------------
  { id: 'wattbike-atom', brand: 'Wattbike', model: 'Atom (2020)', category: 'smart-bike', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 25, accuracyPct: 1, maxWatts: 2500, notes: 'Electronic shifting; FTMS control.' },
  { id: 'technogym-ride', brand: 'Technogym', model: 'Ride', category: 'smart-bike', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 20, accuracyPct: 1, notes: 'FTMS + open apps mode.' },
  { id: 'stages-sb20', brand: 'Stages', model: 'SB20', category: 'smart-bike', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'full', erg: 'full', maxGrade: 25, accuracyPct: 1.5, maxWatts: 2500 },
  { id: 'insideride-e-motion', brand: 'InsideRide', model: 'E-Motion Smart', category: 'rollers', bleFtms: 'partial', antFec: 'partial', power: 'partial', cadence: 'none', sim: 'partial', erg: 'none', resistance: 'partial', speedBroadcast: true, notes: 'Resistance unit dependent.' },

  // ---------------- More popular trainers ----------------
  { id: 'wahoo-kickr-rollr', brand: 'Wahoo', model: 'KICKR ROLLR', category: 'wheel-on', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 10, accuracyPct: 2, maxWatts: 1500, notes: 'Hybrid roller; pair a power source for best accuracy.' },
  { id: 'wahoo-kickr-bike-shift', brand: 'Wahoo', model: 'KICKR BIKE SHIFT', category: 'smart-bike', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 20, accuracyPct: 2, maxWatts: 2200 },
  { id: 'tacx-neo-bike-plus', brand: 'Garmin / Tacx', model: 'NEO Bike Plus', category: 'smart-bike', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 25, accuracyPct: 1, maxWatts: 2200, notes: 'Descent simulation + integrated fan.' },
  { id: 'tacx-flow', brand: 'Garmin / Tacx', model: 'Flow Smart', category: 'wheel-on', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'partial', erg: 'full', resistance: 'partial', speedBroadcast: true, maxGrade: 6, accuracyPct: 5, maxWatts: 800, notes: 'Entry-level; compressed gradients.' },
  { id: 'elite-tuo', brand: 'Elite', model: 'Tuo', category: 'wheel-on', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'partial', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 10, accuracyPct: 3, maxWatts: 1300 },
  { id: 'elite-zumo', brand: 'Elite', model: 'Zumo', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 12, accuracyPct: 2.5, maxWatts: 1700 },
  { id: 'elite-avanti', brand: 'Elite', model: 'Avanti', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 16, accuracyPct: 2, maxWatts: 2000 },
  { id: 'saris-h2', brand: 'Saris', model: 'H2', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 20, accuracyPct: 2, maxWatts: 2000 },
  { id: 'kinetic-rock-roll', brand: 'Kinetic', model: 'Rock and Roll Smart', category: 'wheel-on', bleFtms: 'partial', antFec: 'partial', power: 'full', cadence: 'partial', sim: 'partial', erg: 'partial', resistance: 'partial', speedBroadcast: true, maxGrade: 10, accuracyPct: 5, notes: 'inRide control unit.' },
  { id: 'xplova-noza-s', brand: 'Xplova', model: 'Noza S', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 15, accuracyPct: 2.5, maxWatts: 1500 },
  { id: 'bkool-smart-pro2', brand: 'BKOOL', model: 'Smart Pro 2', category: 'wheel-on', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'partial', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 8, accuracyPct: 5, maxWatts: 1200 },
  { id: 'minoura-kagura', brand: 'Minoura', model: 'Kagura LSD', category: 'wheel-on', bleFtms: 'partial', antFec: 'none', power: 'partial', cadence: 'none', sim: 'partial', erg: 'partial', resistance: 'partial', speedBroadcast: true, maxGrade: 5, accuracyPct: 7, notes: 'Manual + app resistance blend.' },
  { id: 'vanrysel-d500', brand: 'Van Rysel (Decathlon)', model: 'D500', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 12, accuracyPct: 3, maxWatts: 1600 },

  // ---------------- Budget direct-drives ----------------
  { id: 'thinkrider-x7-pro', brand: 'ThinkRider', model: 'X7 Pro', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 15, accuracyPct: 2.5, maxWatts: 1500, notes: 'Budget direct drive; FTMS control.' },
  { id: 'thinkrider-a1', brand: 'ThinkRider', model: 'A1', category: 'wheel-on', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'partial', erg: 'full', resistance: 'partial', speedBroadcast: true, maxGrade: 8, accuracyPct: 5, maxWatts: 1000 },
  { id: 'cycplus-t2', brand: 'Cycplus', model: 'T2', category: 'direct-drive', bleFtms: 'full', antFec: 'partial', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 15, accuracyPct: 2.5, maxWatts: 1500 },
  { id: 'magene-t500', brand: 'Magene', model: 'T500', category: 'direct-drive', bleFtms: 'full', antFec: 'full', power: 'full', cadence: 'full', sim: 'full', erg: 'full', resistance: 'full', speedBroadcast: true, maxGrade: 20, accuracyPct: 1.5, maxWatts: 2200 },

  // ---------------- Indoor bikes (telemetry-focused FTMS) ----------------
  { id: 'schwinn-ic4', brand: 'Schwinn', model: 'IC4 / 800IC', category: 'smart-bike', bleFtms: 'partial', antFec: 'none', power: 'partial', cadence: 'full', sim: 'none', erg: 'none', resistance: 'none', speedBroadcast: true, notes: 'Broadcasts power/cadence; resistance knob is manual (no SIM/ERG).' },
  { id: 'bowflex-c6', brand: 'BowFlex', model: 'C6', category: 'smart-bike', bleFtms: 'partial', antFec: 'none', power: 'partial', cadence: 'full', sim: 'none', erg: 'none', resistance: 'none', speedBroadcast: true, notes: 'Same platform as Schwinn IC4.' },
  { id: 'concept2-bikeerg', brand: 'Concept2', model: 'BikeErg (PM5)', category: 'smart-bike', bleFtms: 'partial', antFec: 'partial', power: 'full', cadence: 'full', sim: 'none', erg: 'none', resistance: 'none', speedBroadcast: true, accuracyPct: 2, notes: 'PM5 broadcasts power/cadence; damper is manual.' },
  { id: 'peloton-bike', brand: 'Peloton', model: 'Bike / Bike+', category: 'smart-bike', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Proprietary ecosystem — no open BLE broadcast; use pedal power meters instead.' },

  // ---------------- Power meters ----------------
  { id: 'garmin-rally', brand: 'Garmin', model: 'Rally (RS/RK/XC)', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1, notes: 'Pedal-based; can override trainer power.' },
  { id: 'favero-assioma', brand: 'Favero', model: 'Assioma DUO', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1, notes: 'BLE CPS + ANT+; excellent value.' },
  { id: 'stages-lr', brand: 'Stages', model: 'LR (dual)', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1.5, notes: 'Crank-based.' },
  { id: 'sram-quarq', brand: 'SRAM / Quarq', model: 'DZero / DFour', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1.5 },
  { id: '4iiii-precision', brand: '4iiii', model: 'Precision 3', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1 },
  { id: 'power2max-ng', brand: 'Power2Max', model: 'NGeco', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1, notes: 'Spider-based; auto-zero.' },
  { id: 'rotor-2inpower', brand: 'Rotor', model: '2INpower SL', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1.5, notes: 'Dual-sided axle-based.' },
  { id: 'magene-p505', brand: 'Magene', model: 'P505', category: 'power-meter', bleFtms: 'none', antFec: 'none', power: 'full', cadence: 'full', sim: 'none', erg: 'none', accuracyPct: 1.5, notes: 'Spider-based; budget dual-sided.' },

  // ---------------- Heart-rate ----------------
  { id: 'wahoo-trackr', brand: 'Wahoo', model: 'TRACKR HR', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'BLE HRS + ANT+.' },
  { id: 'polar-h10', brand: 'Polar', model: 'H10', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Reference-grade chest strap.' },
  { id: 'garmin-hrm-pro', brand: 'Garmin', model: 'HRM-Pro Plus', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Dual BLE/ANT+.' },
  { id: 'coospo-h808s', brand: 'Coospo', model: 'H808S', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none' },
  { id: 'wahoo-tickr', brand: 'Wahoo', model: 'TICKR / TICKR FIT', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Chest strap / optical armband; dual BLE/ANT+.' },
  { id: 'polar-verity-sense', brand: 'Polar', model: 'Verity Sense', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Optical armband; 2 simultaneous BLE connections.' },
  { id: 'garmin-hrm-dual', brand: 'Garmin', model: 'HRM-Dual', category: 'heart-rate', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'BLE + ANT+ chest strap.' },

  // ---------------- Cadence / speed ----------------
  { id: 'wahoo-rpm', brand: 'Wahoo', model: 'RPM Cadence', category: 'cadence-speed', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'full', sim: 'none', erg: 'none', notes: 'BLE CSC + ANT+.' },
  { id: 'garmin-cadence2', brand: 'Garmin', model: 'Cadence Sensor 2', category: 'cadence-speed', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'full', sim: 'none', erg: 'none' },
  { id: 'magene-s3', brand: 'Magene', model: 'S3+ Speed/Cadence', category: 'cadence-speed', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'full', sim: 'none', erg: 'none' },
  { id: 'wahoo-speed', brand: 'Wahoo', model: 'SPEED', category: 'cadence-speed', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'none', sim: 'none', erg: 'none', notes: 'Wheel-hub speed sensor (BLE CSC).' },
  { id: 'xoss-vortex', brand: 'XOSS', model: 'Vortex', category: 'cadence-speed', bleFtms: 'none', antFec: 'none', power: 'none', cadence: 'full', sim: 'none', erg: 'none', notes: 'Dual-mode speed/cadence.' },
];

export interface BrowserSupportRow {
  platform: string;
  webBluetooth: Support;
  antBridge: Support;
  note?: string;
}

export const BROWSER_SUPPORT: BrowserSupportRow[] = [
  { platform: 'Chrome / Edge (desktop)', webBluetooth: 'full', antBridge: 'full' },
  { platform: 'Chrome (Android)', webBluetooth: 'full', antBridge: 'partial', note: 'ANT+ needs an OTG stick.' },
  { platform: 'Opera / Brave / Chromium', webBluetooth: 'full', antBridge: 'full' },
  { platform: 'Firefox (desktop)', webBluetooth: 'none', antBridge: 'none', note: 'Try a browser with Web Bluetooth or WebUSB.' },
  { platform: 'Safari (macOS / iOS)', webBluetooth: 'none', antBridge: 'none', note: 'Demo power is available without hardware.' },
];

export interface ProtocolInfo {
  id: string;
  name: string;
  uuid?: string;
  purpose: string;
}

export const PROTOCOLS: ProtocolInfo[] = [
  { id: 'ftms', name: 'Bluetooth FTMS', uuid: '0x1826', purpose: 'Trainer telemetry + ERG/SIM control (recommended, install-free).' },
  { id: 'fec', name: 'ANT+ FE-C', purpose: 'Trainer control via an ANT+ USB stick and WebUSB.' },
  { id: 'cps', name: 'Bluetooth CPS', uuid: '0x1818', purpose: 'Cycling Power Service — power meters.' },
  { id: 'csc', name: 'Bluetooth CSC', uuid: '0x1816', purpose: 'Cycling Speed & Cadence sensors.' },
  { id: 'hrs', name: 'Bluetooth HRS', uuid: '0x180D', purpose: 'Heart Rate Service — straps & optical monitors.' },
];

export function brandsInCatalog(): string[] {
  return Array.from(new Set(DEVICES.map((d) => d.brand))).sort();
}
