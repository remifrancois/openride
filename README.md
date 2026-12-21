# OpenRide

OpenRide Core is a standalone indoor cycling app. Ride a real road in 3D,
build a structured workout and review your effort in the browser. No sign-in
or subscription is required. Start with demo power or pair a smart trainer.

![Fullscreen ride up Alpe d’Huez with a grade-colored route, power, speed and elevation profile](docs/images/terrain.png)

## Run locally

Use Node.js 22 and npm. From a terminal, run

```sh
git clone https://github.com/remifrancois/openride.git
cd openride
npm ci
npm run dev
```

Open the address printed by Vite, normally [localhost on port 5175](http://localhost:5175/).
Choose **Start ride** for a demo. Hardware pairing on desktop works best
in Chrome or Edge. Local ride history belongs to that browser and address.

| What you want to do | Where to start |
|---|---|
| Pair a trainer, power meter or sensor | [Devices and compatibility](docs/trainer-connectivity.md) |
| Ride one of 66 famous roads in 15 countries, open a GPX or plan a course | [Roads, route planning and 3D terrain](docs/maps.md) |
| Choose from 50 sessions, build intervals or run an FTP test | [Workouts and training load](docs/workouts.md) |
| Inspect telemetry or download FIT, GPX and TCX files | [Activities and export](docs/data-and-export.md) |
| Check which features use external services | [Storage, network access and security](docs/security.md) |

## First ride

1. Open **Ride**. Use the sun or moon at the top right to switch appearance.
   The language menu offers **Français** and **English**. Both settings persist
   in this browser and can change during a ride. The first visit uses dark mode
   and follows the browser language for French, otherwise English.
2. Open **Rider profile** to set rider and bike weight, functional threshold
   power (FTP) and trainer difficulty. Use **Local rider** to add another
   person when a ride is idle. Riders have separate settings, routes and history.
3. Open **Devices** in ride setup. Keep **Demo power** or pair a trainer
   with Bluetooth or ANT+ FE-C. The header shortcut **Connect my devices**
   also opens pairing. Approve the hardware in the browser chooser.
4. Choose **Road → Just ride → Maas Sprint** for a short test, or use
   **Famous roads** to search by name or country. Under **Workout**, select
   a session or keep **No workout** for a free ride.
5. Choose **Start ride**. Press **F** for fullscreen or select **3D** to
   try the camera within the normal map. Drag to rotate and tilt. Use **Pause** to take a break. **Finish & save**
   keeps the part already ridden. Export a FIT, GPX or TCX file from the
   results or **Activities**. If storage fails, export or retry before closing
   the page.

In French, look for **Connecter mes appareils**, **Démarrer** and
**Terminer et enregistrer**.

### Trainer status and control

The header shows pairing, connection, reconnection and failure states. A
connected trainer shows its name. Demo power and a separate power meter leave
the trainer status disconnected. Open the pairing panel to see sensors,
telemetry and any limitations on resistance control.

**Devices** (`/devices`) shows your connections and live readings. **Device
compatibility** (`/compatibility`) lists supported models, protocols and
browser requirements. On a Mac, use Chrome or Edge on localhost, 127.0.0.1
or a trusted HTTPS origin. Firefox lacks Web Bluetooth and WebUSB even on
HTTPS. For a LAN deployment, terminate TLS at a reverse proxy with a trusted
certificate and redirect HTTP to HTTPS there. Browser storage is separate
per browser and origin. For ANT+ you need a compatible USB stick. Close
other trainer apps before pairing.
Pause to change devices or finish a demo before switching to real power.
After a connection loss, check readings and resume when ready. A failed
command or missing power can pause the ride. Check the trainer directly if a
stop cannot be confirmed.

| Training option | How it works |
|---|---|
| Road | Uses rider power, mass, rolling resistance, gravity and drag to calculate speed. Trainer difficulty scales the slope sent to the device. |
| Virtual shifting | Uses cadence and gear to calculate a power target for compatible ERG trainers. |
| Target power or resistance | Uses manual targets within the supported range. |
| Workouts | Choose a plan, build intervals or import `.zwo`, `.mrc` and `.erg` files. Targets can use FTP or absolute watts. |

See [Trainer and sensor connectivity](docs/trainer-connectivity.md) for
protocols, controls and diagnostics. Enable **Debug** in the rider profile
and run `selftest` or `caps` to investigate device availability.

### Workouts

Filter by zone or duration and sort by intensity factor or estimated TSS.
Use **Customize** to make a copy or **New workout** to start with a blank
plan. Change a target by dragging the block up or down. During a workout
the intensity buttons scale the remaining targets. The ramp and 20-minute
FTP tests use fixed protocols. See the [workout guide](docs/workouts.md).

### Courses, ghosts and segments

Use **Just ride** for five routes with local relief and 3D elevation grids.
On other routes 3D loads nearby height tiles on demand. **Follow rider**
locks the view to the bike. Use **F** or **Escape** to exit fullscreen.
The [map guide](docs/maps.md) covers controls, online services and privacy.

Bundled courses and relief maps load from the local server. GPX files are
parsed locally. Imported and planned routes open on **Streets** by default,
including when reopened from **My routes**. If WebGL fails, Core can still
display raster tiles. Choose **Trace** to see only the local course, or
disable **Show a street map for GPX routes** before importing a private
track. A map outage leaves the route available to ride.

Open **Plan** (`/itinerary`, **Planifier** in French) to create a route.

1. Click the map or search for a place or a latitude, longitude pair.
   Drag pins to move them, click the line to insert a stop or use the list
   to reorder and remove stops. Reverse, close a loop, undo or redo edits
   with the toolbar. A plan accepts up to 25 stops and eight avoidance areas.
2. **Follow roads** uses BRouter. Choose road cycling or touring, mark areas
   to avoid and compare up to two alternative routes. Inspect elevation by
   moving over the profile or using the arrow keys. **Direct lines** skips
   routing and uses a flat profile. The editor still requests map tiles.
3. **Find nearby** looks for water, repair stations, cafés or viewpoints
   within 350 m of the first 30 km. Use the plus button to insert a stop.
4. Save to your local route library, download GPX, or choose **Save & ride**
   to open the route in the player. Press **Start ride** when ready.
   Reopen saved plans in the editor to change the original pins. Changed
   geometry creates a separate course, preserving previous ride history.

In **Activities**, choose **Preview** for a route summary. Open the activity
to inspect telemetry by time or distance. Select an interval on the graphs
or choose a best average power window. In **Segments**, filter suggested
roads and segments by country or search for a route.

Use the competition options to race local pacers, replay a compatible
personal best as a ghost or create a timed segment by distance in metres.
**Segments** compares each local rider's best effort and links to your
recorded laps. Demo times and sensor times have separate standings.
Achievements count sensor rides.

Rides belong to the current browser profile and site address. Clearing site
data removes them. Keep exports of rides you want to retain. The standalone
build has no cloud sync or public ranking service. Online rooms require a
separate compatible WebSocket relay.

## Develop and run

After the [local setup](#run-locally), use these commands to check the code
and preview a production build.

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm run preview
```

For hosting, serve `dist/` at the origin root with SPA fallback to
`index.html`. Serve the compressed terrain files as binary assets without
adding a gzip content-encoding header for their internal compression.

### End-to-end tests

After `npm ci`, install the matching Playwright browsers once and run the suite.

```sh
npm run test:e2e:install
npm run test:e2e
npm run test:e2e -- --project=firefox e2e/itinerary.spec.ts
npm run test:e2e:report
```

Playwright builds into `.e2e-dist` and serves it at `127.0.0.1:4185`. Keep that
port free. Each test uses fresh browser storage. The production CSP applies.
The tests cover fullscreen terrain, workouts and intensity, file imports,
device pairing, routes, segments and activities in Chromium and Firefox.
They substitute tile, routing and POI responses and a virtual FTMS device.
Other external requests fail the test. The ride recorder, worker, IndexedDB,
route editing, GPX import and export run in the browser. The HTML report is
in `playwright-report/`. A failed run also retains screenshots and traces
under `test-results/`. Use `npm run test:e2e -- --headed` to watch locally.
On Linux CI, install dependencies with
`npx playwright install --with-deps chromium firefox`.

### Optional configuration

Copy the settings you need from `.env.example` into `.env.local` and rebuild.
Vite exposes these values to the browser. Keep secrets out of them.

| Variable | Use |
|---|---|
| `VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION` | Street map raster tiles and attribution |
| `VITE_TERRAIN_URL` | Terrarium PNG height tiles for 3D on routes without local terrain |
| `VITE_NOMINATIM_URL` | Place search |
| `VITE_OSRM_URL` | Two-place cycling route service |
| `VITE_BROUTER_URL` | BRouter-compatible endpoint for the route editor |
| `VITE_OVERPASS_URL` | Overpass interpreter endpoint for points of interest |
| `VITE_ELEVATION_URL` | OpenTopoData-compatible endpoint for planned routes |
| `VITE_RACE_WS_URL` | Optional race relay |

The public defaults target individual use. Before running a shared service,
configure suitable providers and review their usage conditions, including
[street tiles](https://operations.osmfoundation.org/policies/tiles/),
[search](https://operations.osmfoundation.org/policies/nominatim/) and
[elevation](https://open-meteo.com/en/docs/elevation-api).

## Code and data

- `src/app/` contains the shell, theme controls, preferences and French
  catalog. Add English UI copy through `useTranslation()` and keep any
  interpolation fields in `messages.fr.ts`.
- `src/player/` coordinates the ride, recording, personal best and controls.
  `src/trainer/` contains plugins and the load controller.
- `src/ride-engine/` and `src/physics/` simulate movement.
  [Ride engine design notes](ride-engine-spec.md) describe the original model.
- `src/itinerary/`, `src/map/`, `src/routing/` and `src/elevation/` handle mapping and route data.
  See [famous road sources](src/roads/SOURCES.md), [course geometry](src/player/courses/README.md) and
  [offline terrain](public/terrain/README.md) for sources and attribution.
- `src/workouts/` contains the plan collection, builder, scheduling, imports and alerts.
- `src/models/`, `src/recording/`, `src/segments/` and `src/export/` cover
  [data, statistics and export](docs/data-and-export.md).
- `src/multiplayer/` separates local races from optional relay transport.
  See [security and data boundaries](docs/security.md).

Vitest exercises React flows in jsdom, storage, route interpolation, trainer
protocols and simulated transports. Real device pairing, resistance and
calibration require checks on the target hardware.
