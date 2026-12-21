# Trainer & Sensor Connectivity

## Connect before a ride

Use **Devices** in ride setup or **Connect my devices** in the header.
The page at `/devices` lists connections and live values. Check the browser
and hardware guide at `/compatibility` if pairing is unavailable.

On desktop, use Chrome or Edge on localhost, 127.0.0.1 or a trusted HTTPS
origin. Firefox does not expose the required Bluetooth and USB interfaces.
A certificate alone cannot add those APIs. For another computer on a LAN,
use a trusted HTTPS reverse proxy. Browser storage is isolated by origin.
See [secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts),
[Web Bluetooth support](https://caniuse.com/web-bluetooth) and
[WebUSB support](https://caniuse.com/webusb).

## The device abstraction

Everything above the radio speaks one contract — `TrainerDevice`
(`src/trainer/types.ts`):

```ts
interface TrainerDevice {
  readonly capabilities: TrainerCapabilities; // power/cadence/sim/erg/resistance/ranges/maxGrade
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  setSimulation(params: SimulationParams): Promise<void>;   // SIM: grade, crr, cw, wind, masses
  setTargetPower(watts: number): Promise<void>;             // ERG
  setResistanceLevel(level: number): Promise<void>;         // "strength on the wheel"
  onTelemetry(cb): Unsubscribe;
  onStatus(cb): Unsubscribe;
  calibrate?(): Promise<CalibrationResult>;                 // spindown
}
```

Implementations: `BleFtmsTrainer` (Web Bluetooth), `AntFecTrainer` (WebUSB),
`MockTrainerDevice` (deterministic, hardware-free). Sensors (power meter, HR,
cadence/speed) use a parallel `SensorHandle` contract.

Devices are created by **plugins** (`src/trainer/plugins/`). A plugin declares
its protocol, availability in the current environment (with a human reason when
unavailable), and a `connect()` that returns a normalized handle. Community
plugins register at runtime: `pluginRegistry.register(myPlugin)`.

## Bluetooth FTMS (0x1826)

The primary protocol — install-free in Chrome/Edge. Codec: `src/trainer/ftms-codec.ts`
(pure, fully unit-tested).

| Characteristic | UUID | Direction | Purpose |
|---|---|---|---|
| Indoor Bike Data | 0x2AD2 | notify → app | telemetry: speed, cadence, power, distance, resistance, energy, HR |
| Control Point | 0x2AD9 | write + indicate | request control, start/stop, ERG, SIM, resistance, spindown |
| Feature | 0x2ACC | read | capability discovery (two 32-bit bitfields) |
| Supported Resistance Range | 0x2AD6 | read | min/max/increment (×0.1) |
| Supported Power Range | 0x2AD8 | read | min/max/increment (W) |
| Fitness Machine Status | 0x2ADA | notify → app | user stop/pause, target changes, spindown progress, control loss |

**Indoor Bike Data pitfall:** flag bit 0 is *More Data* — instantaneous speed is
present when bit 0 == **0** (the field is absent when the flag is set). The codec
decodes **all** optional fields (avg speed/cadence/power, total distance u24,
resistance s16, energy, MET, elapsed/remaining time).

**Control commands** (Control Point opcodes):

| Op | Command | Encoding |
|---|---|---|
| 0x00 | Request Control | — |
| 0x05 | Set Target Power (ERG) | sint16 LE watts |
| 0x04 | Set Target Resistance | sint16 LE ×0.1 |
| 0x11 | Set Indoor Bike Simulation | wind sint16 (0.001 m/s), grade sint16 (0.01 %), crr u8 (0.0001), cw u8 (0.01 kg/m) |
| 0x13 | Spin Down Control | 0x01 start / 0x02 ignore |
| 0x07 / 0x08 | Start / Stop | Stop includes parameter 0x01 |

**Pairing** reads features and supported ranges, subscribes to telemetry and
available status notifications, and requests control using Control Point
indications. The first ride target starts the trainer. Pairing alone does
not send Start. A trainer may remain available for telemetry if control is
unavailable. The header reports the radio connection. Open the device panel
for control warnings.

### Auto-reconnect

On an unexpected GATT disconnect the device enters `reconnecting` and retries
`gatt.connect()` + full service setup with exponential backoff — **1s, 2s, 4s,
8s, 16s** (5 attempts) — reusing the already-authorized `BluetoothDevice` (no
chooser re-prompt). Explicit `disconnect()` never triggers retries. After the
attempts are exhausted the status becomes `failed`.

### Machine Status & control-permission loss

Machine Status (0x2ADA) is decoded into typed events: reset, stopped/paused by
user, safety key, target power/resistance changed, SIM params changed, spindown
progress, and **control permission lost** (op 0xFF). On control loss OpenRide pauses the ride, disables further
load commands and reports the problem. Close competing apps, reconnect and
resume when ready.

### Spindown calibration

`calibrate()` writes Spin Down Control (0x13, start) and resolves when Machine
Status reports spindown success/error (90 s timeout). Procedure on most wheel-on
trainers: pedal up to the target speed shown by the trainer, stop pedaling, wait
for the flywheel to coast down. Direct-drive trainers such as the Tacx NEO need
no calibration.

## ANT+ FE-C over WebUSB

For ANT+-only trainers, OpenRide drives a Garmin/Dynastream **ANT+ USB stick**
directly from the browser (WebUSB, Chrome/Edge desktop). Code: `src/trainer/ant/`.

- **Framing** (`ant-codec.ts`): `[0xA4, len, msgId, payload…, XOR checksum]`,
  parsed by an incremental parser that reassembles split USB reads and resyncs
  past corrupt frames.
- **Channel bring-up:** reset → set ANT+ network key → assign slave channel →
  channel id (device type **17**, wildcard pairing) → period **8192** (~4 Hz) →
  RF **57** (2457 MHz) → open. The first broadcast completes pairing (15 s timeout).
- **Telemetry:** page **16** (General FE: elapsed, distance, speed ×0.001 m/s)
  and page **25** (Trainer: cadence, 12-bit instantaneous power; 0xFF/0xFFF =
  invalid).
- **Capabilities** come from page **54**. Control depends on the advertised
  modes. USB writes and radio acknowledgements are checked separately.
- **Control (acknowledged data):** page **49** target power (×0.25 W), page
  **51** track resistance (grade ×0.01 % with −200 % offset, crr ×5·10⁻⁵),
  page **48** basic resistance (×0.5 %), page **1** spin-down request.

**Windows note:** WebUSB needs the WinUSB driver bound to the stick (use Zadig);
the default ANT/libusb driver blocks browser access. Close Garmin Express or any
other app holding the stick.

## BLE sensors

| Sensor | Service | Measurement | Decoding |
|---|---|---|---|
| Power meter | CPS 0x1818 | 0x2A63 | instantaneous power + optional wheel/crank revolution data |
| Heart rate | HRS 0x180D | 0x2A37 | u8/u16 bpm per flags |
| Cadence/speed | CSC 0x1816 | 0x2A5B | cumulative revolutions + 1/1024 s event times, wrap-safe |

Cadence/speed are derived from successive cumulative revolution counts with
16-bit (crank) / 32-bit (wheel) wrap handling; wheel speed uses a configurable
circumference (default 2.105 m ≈ 700×25c).

**Power arbitration:** when a power meter is paired it takes priority over the
trainer's power in the `PriorityPowerArbiter` (staleness-checked, EMA-smoothed),
so pedal-based watts drive the avatar while the trainer still receives SIM grade.

## Control strategies

| Mode | Who drives | What is sent |
|---|---|---|
| SIM (default) | Ride Engine | grade (smoothed, difficulty-scaled, brand-clamped) + crr + cw at ~1 Hz |
| ERG | user / workout | fixed target watts |
| Resistance | user | absolute resistance level within the advertised range |
| Virtual shifting | ride store | ERG target recomputed from cadence × gear × grade (throttled: ≥3 W delta or 2 s heartbeat) |

**Trainer difficulty** (0–100 %) scales the SIM grade only — the avatar's
physics always use the true grade, so leaderboard results are comparable across
difficulty settings.

**Virtual shifting** (`src/ride-engine/virtual-shifting.ts`) emulates a 24-gear
drivetrain (log-spaced ratios 1.0 → 4.55): wheel speed = cadence/60 × ratio ×
circumference; the ERG target is the steady-state power to hold that speed on
the current grade (gravity + rolling + aero). Shifting up at constant cadence
demands more watts — exactly like a smaller sprocket. SIM is suspended while
virtual shifting is active so the two control modes never fight.

The load controller ramps changes in simulated grade. Workout targets take
precedence over manual modes. A pause or finish requests release of the
applied load. Check the trainer if the app reports an unconfirmed stop.
Physical device support depends on the trainer, firmware and browser.

## Structured training

[Workout intervals](workouts.md) use the ride's moving time. The current
target is resolved from the step, profile FTP and session intensity. Changes
are applied through the same load controller as manual ERG commands, including
the device's supported range, increments and rate limits. Intensity adjustments
while paused take effect on resume. Free intervals and the measured part of
the 20-minute FTP test return to road simulation where available.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Trainer not in the Bluetooth chooser | Another app (Zwift/Garmin) holds the connection | Close other apps; power-cycle the trainer |
| Chooser never appears | Insecure context or unsupported browser | Use Chrome/Edge over HTTPS or localhost |
| Resistance doesn't change on climbs | Trainer lacks SIM (see `/devices`), or difficulty at 0 % | Check capabilities in the Debug console (`caps`) |
| ANT+ stick not found (Windows) | libusb/ANT driver bound | Replace with WinUSB via Zadig |
| Random disconnects mid-ride | RF interference / distance | Move closer and check the header. Bluetooth makes up to five reconnection attempts. |
| Power spikes/drops | Both trainer + power meter paired with bad meter battery | Unpair the meter or replace its battery (arbiter prefers the meter) |

Turn on **Debug** in the rider profile to watch raw TX/RX frames with decoded payloads
and run `selftest` in the debug shell.
