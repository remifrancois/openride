import { project, unpack } from './terrain';

export interface HeightGrid {
  world: number; left: number; top: number; width: number; height: number;
  z: Int16Array; // north to south in quarter metres
}

const tiles = import.meta.env.VITE_TERRAIN_URL || 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const cache = new Map<string, Promise<Int16Array>>();
const zoom = 12;
const count = 2 ** zoom;

export function tileAt(lon: number, lat: number) {
  const [x, y] = project(lon, lat);
  return [Math.floor(x * count), Math.floor(y * count)] as const;
}

export function heightAt(grid: HeightGrid, x: number, y: number) {
  const px = Math.max(0, Math.min(grid.width - 1.001, x));
  const py = Math.max(0, Math.min(grid.height - 1.001, y));
  const i = Math.floor(px), j = Math.floor(py);
  const a = px - i, b = py - j;
  const k = j * grid.width + i, l = k + grid.width;
  const z = grid.z;
  return ((z[k] * (1 - a) + z[k + 1] * a) * (1 - b) + (z[l] * (1 - a) + z[l + 1] * a) * b) / 4;
}

export async function localHeights(id: string): Promise<HeightGrid> {
  const raw = await unpack(id + '.bin');
  const [level, width, height, left, top] = new Uint32Array(raw, 0, 5);
  const z = new Int16Array(raw, 20);
  if (width * height !== z.length || z.length > 2000000) throw new Error('Invalid terrain grid');
  return { world: 256 * 2 ** level, width, height, top, left, z };
}

export function decodeHeights(pixels: Uint8ClampedArray) {
  const data = new Int16Array(pixels.length / 4);
  for (let i = 0; i < data.length; i++) {
    const k = 4 * i;
    const metres = pixels[k] * 256 + pixels[k + 1] + pixels[k + 2] / 256 - 32768;
    data[i] = Math.max(-32768, Math.min(32767, Math.round(metres * 4)));
  }
  return data;
}

async function download(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) throw new Error('Elevation tiles unavailable');
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
    try {
      if (bitmap.width !== 256 || bitmap.height !== 256) throw new Error('Invalid grid size');
      const surface = document.createElement('canvas');
      surface.width = surface.height = 256;
      const ctx = surface.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return decodeHeights(ctx.getImageData(0, 0, 256, 256).data);
    } finally { bitmap.close(); }
  } finally { clearTimeout(timer); }
}

function tile(x: number, y: number) {
  const url = tiles.replace('{z}', String(zoom)).replace('{x}', String((x + count) % count)).replace('{y}', String(y));
  if (!cache.has(url)) {
    if (cache.size >= 24) cache.delete(cache.keys().next().value!);
    const ready = download(url);
    cache.set(url, ready);
    void ready.catch(() => cache.delete(url));
  }
  return cache.get(url)!;
}

/** Bounded, moving 3×3 window. Adjacent windows reuse their overlapping tiles. */
export async function remoteHeights(x: number, y: number): Promise<HeightGrid> {
  const width = 768;
  const z = new Int16Array(width * width);
  await Promise.all(Array.from({ length: 9 }, async (_, i) => {
    const dx = i % 3, dy = Math.floor(i / 3);
    const part = await tile(x - 1 + dx, y - 1 + dy);
    for (let r = 0; r < 256; r++) z.set(part.subarray(256 * r, 256 * (r + 1)), (dy * 256 + r) * width + dx * 256);
  }));
  return { world: 256 * count, left: (x - 1) * 256, top: (y - 1) * 256, width, height: width, z };
}
