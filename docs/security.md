# Security Posture — Core App

## Identity and network access

A local profile separates each rider's settings, routes and activity history
within one browser origin. Anyone using that profile can switch riders, read
or delete data. Segment times are shared. There is no account login in Core.
Existing local identities are retained on upgrade.

Bundled courses, relief maps, fonts, GPX import and local races work without
remote services. The street map requests tiles for the viewed area. It opens
by default for famous roads, GPX and planned courses. For a private track, disable the GPX
street map in **Add route** before opening the file. The file stays local.
Tile requests can reveal the approximate location of the route.

The five **Just ride** courses use local height grids. Elsewhere, selecting
3D or entering fullscreen can request height tiles for the area around the
rider. A GPX opened with the street map preference disabled starts fullscreen
in trace mode. Choosing 3D manually still makes tile requests. The [map
guide](maps.md) lists the controls and provider configuration.

Workout files are read locally. Imported plans and sound settings are
stored per rider. The [workout guide](workouts.md) lists format limits.

The route editor loads online tiles. A place name goes to the geocoder on
search. Coordinates entered directly are parsed locally. With **Follow roads**,
edits send waypoints and avoidance circles to BRouter, which returns road
geometry and available elevations. **Direct lines** omits that request.
**Find nearby** sends sampled coordinates for the first 30 km to Overpass.
The separate two-place planner sends endpoints to OSRM and, if enabled,
sampled coordinates to the elevation provider.

The optional online race mode shares rider ID, display name, route
and live race data with the configured relay. Review logs and activity files
for personal information before sharing them.

## Content-Security-Policy

`vite.config.ts` injects a CSP `<meta>` tag **at build time only** (the dev
server needs inline scripts for HMR):

- `default-src 'self'`, `script-src 'self'`, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`
- `connect-src` restricts requests to the app, tile, geocoding, routing, POI and
  elevation origins. The optional race relay adds its own origin at build time.
- `worker-src 'self' blob:` permits the ride loop worker
- `img-src` permits local images, map tiles, data and blob URLs
- `font-src` permits local fonts and data URLs

A `strict-origin-when-cross-origin` referrer policy applies in dev and prod.

## Untrusted input validation

| Boundary | Validation | Code |
|---|---|---|
| Workout files | Size, interval count, duration and power bounds. MRC and ERG require ordered timestamps. ZWO rejects XML entity and document type declarations. | `src/workouts/import.ts`, `src/workouts/zwo.ts`, `src/workouts/model.ts` |
| 3D height tiles | Requests omit credentials, check response status and require 256 × 256 pixels. The cache holds up to 24 tiles. | `src/map/heightmap.ts` |
| Multiplayer peers (WS relay) | structural checks, finite numbers, power ≤ 2500 W, speed ≤ 130 km/h, distance clamped to route, name length ≤ 40, snapshot ≤ 100 peers, duplicate ids collapsed | `src/multiplayer/peer-validation.ts` |
| `joined` relay message | typed field checks with safe defaults | `src/multiplayer/websocket-transport.ts` |
| Nominatim geocoding | array shape, lat ∈ [−90, 90], lon ∈ [−180, 180], non-empty names; query length capped (200), result limit capped (10) | `src/routing/geocode.ts` |
| OSRM routing | every coordinate pair range-checked, finite non-negative distance; invalid responses stop planning | `src/routing/geocode.ts` |
| BRouter and Overpass | Coordinate ranges, waypoint and zone limits, bounded route length, point counts and POI labels | `src/itinerary/routing.ts` |
| Open-Meteo or OpenTopoData elevation | invalid batches rejected, flat profile with a warning on failure | `src/elevation/elevation.ts` |
| BLE/ANT frames | length-guarded DataView decoding; ANT frames checksum-verified with resync | `src/trainer/ftms-codec.ts`, `src/trainer/ant/ant-codec.ts` |
| localStorage | all reads exception-safe with fallbacks (corrupt JSON never throws) | `src/lib/storage.ts` |

React renders all remote strings as text (no `dangerouslySetInnerHTML` anywhere
in the codebase), so validated-but-hostile names cannot inject markup.

## Device safety

- SIM grade is clamped to the per-brand maximum before reaching the trainer.
- Resistance targets are clamped to the device-advertised range (0x2AD6).
- Virtual-shifting ERG targets are capped by the device power range (default
  ≤1500 W), and SIM/ERG modes are mutually exclusive so commands never fight.

## Supply chain

- Use the checked-in lockfile with `npm ci`. Review dependency updates and
  run `npm audit` as part of release preparation.
- ESLint (typescript-eslint strict-ish) and `tsc --strict` run in CI-able
  scripts (`npm run lint`, `npm run typecheck`).

## Known limitations (client-side reality)

- **Local data is user-editable.** localStorage leaderboards/badges are honest
  for one household; competitive integrity at scale requires server-side
  validation, which belongs to the cloud distribution. The client already
  clamps peer data so a hostile peer cannot corrupt *your* standings UI.
- **Web Bluetooth/WebUSB device trust:** the browser chooser is the consent
  boundary; OpenRide never auto-connects to devices the user didn't pick.
