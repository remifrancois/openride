# Roads, route planning and 3D terrain

## Choose a road

Open **Ride → Road**. On a small screen, tap **Road** to open the route chooser.

| Tab | Use |
|---|---|
| Famous roads | Browse 66 courses across 15 countries. Search by name or region and filter by country. |
| My routes | Reopen bookmarks, GPX imports and saved plans. |
| Just ride | Pick one of five local courses with bundled terrain. |
| Plan A → B | Calculate a point-to-point route or open the full itinerary editor. |

Course length and ascent are calculated from each included track. The reference length and ascent shown on hover can differ because of endpoints, elevation sampling and smoothing. The tracks describe indoor rides. Check current access and road conditions independently before riding outside.

## Explore the map

- **Terrain** shows local relief on the five original courses. **Trace** draws the route and a scale without an online basemap on other courses.
- **Streets** requests map tiles from the configured provider. If WebGL is unavailable the player can display raster tiles. A failed request leaves the route available with a retry control.
- **3D** projects the road onto an elevation mesh. Slope colors mark the road ahead. The arrow shows the rider’s direction. Tree positions and land colors are illustrative. This view uses a software renderer and works without WebGL.
- Press **F** or the expand button for fullscreen. The default fullscreen view uses 3D where enabled. Drag horizontally to turn and vertically to tilt. Use **+** and **−** or the wheel to zoom. **Follow rider** can hold the camera at a point on the route. Reset the camera with the circular arrow or double-click.
- Press **F**, **Escape** or the minimize button to return. The ride continues with its original map selection. If the browser declines native fullscreen the player fills the available tab.

The displayed mesh and the road profile come from different sources. The rider's grade, trainer resistance and elevation graph follow the course profile. Switching map layers leaves the simulation unchanged.

## Connected and local maps

Alpe d’Huez, Maas Sprint, Central Park, Big Sur and Lac d’Annecy include local height grids under **Just ride**. For other routes, 3D requests a moving three-by-three window of Terrarium tiles from [Mapzen via AWS Open Data](https://registry.opendata.aws/terrain-tiles/) or the configured `VITE_TERRAIN_URL`. Each tile is a 256 × 256 PNG. Nearby tiles are reused in memory. A failed load returns to the trace with a retry button.

For a private GPX track, switch off **Show a street map for GPX routes** in **Add route** before importing. Fullscreen then starts on the trace. Manually opening Streets or 3D can disclose the approximate area to the tile provider. See [network requests and storage](security.md).

## Build an itinerary

Open **Plan** at `/itinerary`. Search for a place, enter coordinates or click the map. Add points by clicking the route line, drag markers and use the sidebar to change the order. The editor supports up to 25 stops and eight avoidance areas. Reverse a route, close a loop, undo or redo edits. Compare routing alternatives with **Follow roads**, or use **Direct lines** without a routing service. Use **Find nearby** to request points of interest along the first 30 km. Review the profile and totals before saving, exporting GPX or selecting **Save & ride**.

## Data credits

- [Famous road inputs, coordinates and licenses](../src/roads/SOURCES.md)
- [Original five course tracks](../src/player/courses/README.md)
- [Terrain and map credits](../public/terrain/README.md)
- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
