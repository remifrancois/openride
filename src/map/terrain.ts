/** Web Mercator world coordinates, expressed in zoom-zero tiles. */
export function project(lon: number, lat: number): [number, number] {
  return [lon / 360 + 0.5, 0.5 - Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI)];
}

export interface Terrain {
  image: HTMLCanvasElement;
  worldSize: number;
  left: number;
  top: number;
  labels: [number, number, string, number][];
}

export async function unpack(path: string) {
  const res = await fetch('/terrain/' + path);
  if (!res.ok || !res.body) throw new Error('Terrain unavailable');
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

interface Features {
  paths: Record<string, number[][]>;
  labels: Terrain['labels'];
}

const cache = new Map<string, Terrain>();

/** Render a shaded relief layer from a local quarter-metre elevation grid.
 * Sources, projection and data licence are documented in public/terrain. */
export async function terrainFor(id: string, lightMode = false): Promise<Terrain> {
  const key = id + (lightMode ? '-light' : '-dark');
  const cached = cache.get(key);
  if (cached) return cached;
  const [grid, streets] = await Promise.all([unpack(id + '.bin'), unpack(id + '.geo')]);
  const [zoom, width, height, left, top] = new Uint32Array(grid, 0, 5);
  const worldSize = 256 * 2 ** zoom;
  const z = new Int16Array(grid, 20);
  if (width * height !== z.length || z.length > 2_000_000) throw new Error('Invalid terrain grid');
  const { paths, labels }: Features = JSON.parse(new TextDecoder().decode(streets));
  const image = document.createElement('canvas');
  const scale = 2;
  image.width = width * scale;
  image.height = height * scale;
  const g = image.getContext('2d')!;
  const pixels = g.createImageData(image.width, image.height);
  const metres = 40075017 / worldSize / Math.cosh(Math.PI * (1 - 2 * (top + height / 2) / worldSize));
  const contours = id === 'alpe' || id === 'coastal' || id === 'annecy';
  // Convert quarter-metres and shade with 2× vertical exaggeration.
  const step = id === 'coastal' ? 25 : 40;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const px = Math.min(width - 2, x >> 1);
      const py = Math.min(height - 2, y >> 1);
      const i = py * width + px;
      const a = z[i] / 4, b = z[i + 1] / 4, c = z[i + width] / 4, d = z[i + width + 1] / 4;
      const rx = (x % 2) * 0.5, ry = (y % 2) * 0.5;
      const h = (a * (1 - rx) + b * rx) * (1 - ry) + (c * (1 - rx) + d * rx) * ry;
      const dx = (b - a) * (1 - ry) + (d - c) * ry;
      const dy = (c - a) * (1 - rx) + (d - b) * rx;
      const slope = Math.sqrt(dx * dx + dy * dy);
      const shade = (dx * 0.78 + dy * 0.62) / Math.sqrt(slope * slope + 0.25 * metres * metres);
      const edge = Math.abs(h - Math.round(h / step) * step);
      const contour = contours && slope > 0.5 && edge < slope * 0.21 ? 9 : 0;
      const light = shade * (contours ? 31 : 12) + contour + Math.min(20, Math.max(0, h / 105));
      const water = id === 'coastal' && h <= 1;
      const j = (y * image.width + x) * 4;
      pixels.data[j] = water ? (lightMode ? 150 : 17) : (lightMode ? 201 : 30) + light * 0.9;
      pixels.data[j + 1] = water ? (lightMode ? 203 : 53) : (lightMode ? 219 : 54) + light;
      pixels.data[j + 2] = water ? (lightMode ? 225 : 70) : (lightMode ? 201 : 53) + light * 0.92;
      pixels.data[j + 3] = 255;
    }
  }
  g.putImageData(pixels, 0, 0);
  g.scale(scale, scale);
  g.lineJoin = g.lineCap = 'round';
  function paint(key: string, color: string, lineWidth = 0) {
    const list = paths[key];
    if (!list) return;
    g.beginPath();
    for (const path of list) {
      g.moveTo(path[0], path[1]);
      for (let j = 2; j < path.length; j += 2) g.lineTo(path[j], path[j + 1]);
    }
    if (lineWidth) {
      g.strokeStyle = color;
      g.lineWidth = lineWidth;
      g.stroke();
    } else {
      g.fillStyle = color;
      g.fill('evenodd');
    }
  }
  paint('park', lightMode ? '#aecf9e' : '#36583f');
  paint('lake', lightMode ? '#95cde2' : '#133b50');
  paint('river', lightMode ? '#93c9e8' : '#23526a', id === 'rotterdam' ? 48 : id === 'central-park' ? 44 : 2);
  paint('stream', lightMode ? '#69b0d1' : '#285368', 0.9);
  paint('coast', '#41849b', 0.65);
  paint('minor', lightMode ? '#f8fff8b0' : '#c4e0d033', 0.55);
  paint('road', lightMode ? '#ffffffdb' : '#c4e0d049', 0.9);
  paint('main', lightMode ? '#ffffff' : '#c4e0d070', 1.15);
  const result = { image, left, top, worldSize, labels };
  if (cache.size >= 2) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
