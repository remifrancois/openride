export const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = import.meta.env.VITE_TILE_ATTRIBUTION as string | undefined;

/** Visible XYZ tiles in the same Web Mercator frame as the route canvas.
 * Only request what is on screen. HTTP caching stays with the browser. */
export function visibleTiles(width: number, height: number, world: number, left: number, top: number) {
  if (!width || !height || !Number.isFinite(world) || world < 1) return [];
  let z = Math.max(0, Math.min(19, Math.round(Math.log2(world / 256))));
  while (z > 0 && width * height / (world / 2 ** z) ** 2 > 48) z--;
  const n = 2 ** z;
  const span = world / n;
  const tiles = [];
  for (let y = Math.max(0, Math.floor(-top / span)); y < Math.min(n, Math.ceil((height - top) / span)); y++) {
    for (let x = Math.max(0, Math.floor(-left / span)); x < Math.min(n, Math.ceil((width - left) / span)); x++) {
      const px = Math.round(left + x * span);
      const py = Math.round(top + y * span);
      tiles.push({
        url: TILE_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)),
        style: { left: px, top: py, width: Math.round(left + (x + 1) * span) - px, height: Math.round(top + (y + 1) * span) - py },
      });
    }
  }
  return tiles;
}
