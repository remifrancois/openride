# Data, Statistics & Export

How OpenRide Core models, persists, aggregates and exports ride data.

## Review a ride

Open **Activities** and choose **Preview** on a row for a quick summary.
Open the detail page to inspect the route and telemetry. Change the
horizontal axis between time and distance, zoom into an effort, and move
the cursor over the charts to compare readings at the same point. Power
records use the available recorded samples. Missing sensor data stays
unavailable.

A [workout](workouts.md) uses moving time for interval changes. Saved
samples retain the measured watts even when the trainer target differs.
The workout list estimates load from planned power. The summary derives
its values from the actual ride.

## Domain model (`src/models/types.ts`)

```
UserProfile        rider identity + physics params (weight, FTP, difficulty, units)
DeviceRecord       a paired device (protocol, kind, capabilities)
RideSample         1 Hz telemetry: t, watts, km, speed, velocity, cadence?, hr?,
                   grade, elevation, position
ActivitySummary    ~30 aggregates computed from samples (see Statistics)
Activity           a ride: meta + summary + samples[] + route geometry
ActivityIndexEntry lightweight listing row (no samples) + denormalized aggregates
StoredRoute        a saved route (points, distance, gain, source)
```

## Storage by rider

`src/models/repository.ts` keeps a separate index, profile and saved routes
for each local rider. Schema v3 stores activity blobs in IndexedDB and reads
legacy localStorage blobs on demand. Storage helpers live in
`src/lib/storage.ts` and `src/lib/idb.ts`.

```
openride-core:<userId>:schema-version      current layout version (3)
openride-core:<userId>:activities-index    lightweight ActivityIndexEntry[]
openride-core:<userId>:activity:<id>       full Activity in IndexedDB or fallback storage
openride-core:<userId>:routes              StoredRoute[]
openride-core:<userId>:profile             UserProfile
openride-plans-<userId>                    custom and imported workouts
openride-alerts-<userId>                   sound, countdown and heart rate settings
```

Segment definitions and per-segment effort lists are shared by riders in
this browser origin. Each rider has distinct demo and sensor times. Demo
rides stay visible in history and do not earn badges. Deleting a ride
removes its recorded efforts. The language and appearance keys
`openride-language` and `openride-theme` apply across local riders.

### Design rules (scale-aware)

- **The index carries every aggregate the UI needs** (distance, duration, gain,
  avg/max power, energy, W/kg) so listing rides and computing profile stats is
  O(rides) over small rows — per-second sample arrays are only deserialized when
  opening one activity.
- **Efforts are partitioned per segment** — recording an effort rewrites one
  segment's list, never a global array. Each list is capped (500) with **every
  rider's PR always retained**, then most-recent history.
- **Schema versioning** — `SCHEMA_VERSION` is persisted per user; v1→v2 added the
  denormalized index aggregates (old entries are backfilled lazily) and the
  per-segment effort partitioning (the legacy aggregate key is migrated
  transparently on first read).
- **Quota-safe writes** — saving an activity verifies the (large) blob actually
  persisted before indexing it, so a quota failure can't create a dangling index
  entry.

## Statistics (`src/models/activity-stats.ts`)

Pure functions over `RideSample[]`:

- avg/max power, speed, cadence, HR; moving time; elevation gain/loss/min/max
- **Normalized Power** (30 s rolling average → 4th-power mean → 4th root)
- **TSS / Intensity Factor** (needs FTP), energy (kJ) and calories
- **Variability index** (NP/avg), **efficiency factor** (NP/avg HR),
  **work above FTP**, average **W/kg**
- **Power zones** (Coggan Z1–Z7 as fractions of FTP) and **HR zones** (Z1–Z5)
- **Per-km splits** (time, avg power, avg speed, gain)

The **badge engine** (`src/models/badges.ts`) folds the activity index, segment
efforts and race results into `ProfileStats` and evaluates 14 badge rules
(distance, climbing, power, segments, racing, milestones), preserving each
badge's original `earnedAt` across refreshes.

## Export (`src/export/`)

Every activity downloads in three formats from its detail page:

### FIT (binary)

The binary encoder in `fit.ts` writes the following fields.

- 14-byte header (`.FIT` magic, protocol 2.0, data size, header CRC)
- `file_id` → one `record` message per sample → `session` → `activity`
- Encodings: FIT epoch (1989-12-31), **semicircles** for lat/lon
  (deg × 2³¹/180), altitude `(m+500)×5`, distance `m×100`, speed `m/s×1000`
- Table-based **CRC-16** trailer over header + data

Unit tests recompute both CRCs, verify sizes and the per-record byte cost.

### GPX 1.1

Track with `ele`/`time` per point plus the Garmin **TrackPointExtension**
(`gpxtpx:hr`, `gpxtpx:cad`) and `<power>` (read by Strava/intervals.icu).
Titles are XML-escaped.

### TCX

`Activity Sport="Biking"` with one lap (totals, calories), trackpoints carrying
position/altitude/distance/HR/cadence and `ns3:TPX/ns3:Watts`, plus lap
`AvgWatts`/`MaxWatts` extensions.

### Sync

Core exports files locally. You can import them into a compatible service
manually. Review location and sensor details before sharing an export.

## Recording pipeline

```
engine state (10 Hz) ──► ActivityRecorder.record()   (1 Hz throttle, 12 h cap)
ride finished        ──► recorder.build(meta)        (summary computed)
                     ──► repository.saveActivity()   (blob + index, quota-safe)
                     ──► recordEffortsForRide()      (segment efforts detected)
                     ──► refreshBadges()             (stats + shared profile blob)
```

Effort detection interpolates the crossing times of each segment's
`[startM, endM]` range from the samples' cumulative distance, and averages
power and speed inside the range. On a loop the detector considers each
completed crossing separately. The recorder also captures boundary samples
on pause and finish.
