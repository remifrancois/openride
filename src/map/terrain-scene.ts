import { heightAt, type HeightGrid } from './heightmap';
import { project } from './terrain';

export type GPS = [number, number];
export interface Camera { center: GPS; yaw: number; tilt: number; range: number }
export interface RoadVertex { x: number; y: number; grade: number; distance: number }
interface ScreenPoint { x: number; y: number; depth: number }
interface Vertex extends ScreenPoint { r: number; g: number; b: number }
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const rad = Math.PI / 180;
const slopeColour = (g: number) => g < -2 ? '#6fd5ff' : g < 3 ? '#a8ef70' : g < 6 ? '#ffe261' :
  g < 9 ? '#ff9e38' : g < 12 ? '#ff6339' : '#cc3042';

export function bearing(a: GPS, b: GPS) {
  return Math.atan2((b[0] - a[0]) * Math.cos(a[1] * rad), b[1] - a[1]);
}

export function gridPoint(grid: HeightGrid, gps: GPS) {
  const [u, v] = project(...gps);
  return { x: u * grid.world - grid.left, y: v * grid.world - grid.top };
}

/** A perspective camera in local metres. Its aim follows the actual ground under the bike. */
export function projection(grid: HeightGrid, camera: Camera, w: number, h: number) {
  const { center, yaw, range, tilt } = camera;
  const metres = 40075017 * Math.cos(clamp(center[1], -85.05, 85.05) * rad) / grid.world;
  const c = gridPoint(grid, center);
  const base = heightAt(grid, c.x, c.y);
  const right = Math.cos(yaw), forward = Math.sin(yaw);
  const focal = Math.max(h * 1.13, w * .63);
  const pitch = tilt * rad;
  // Raise the camera on a steep upslope so it can't enter the hillside behind the rider.
  const behind = heightAt(grid, c.x - forward * Math.cos(pitch) * range / metres,
    c.y + right * Math.cos(pitch) * range / metres);
  const rise = Math.max(range * Math.sin(pitch), behind - base + range * .19);
  const back = range * Math.cos(pitch);
  const lens = Math.hypot(back, rise);
  const sin = rise / lens, cos = back / lens;
  function screen(x: number, y: number, elevation = heightAt(grid, x, y)): ScreenPoint {
    const east = (x - c.x) * metres, north = (c.y - y) * metres;
    const dx = right * east - forward * north;
    const dy = forward * east + right * north;
    const dz = elevation - base;
    const depth = lens + dy * cos - dz * sin;
    const scale = focal / Math.max(1, depth);
    return { x: w / 2 + dx * scale, y: h * .61 - (dy * sin + dz * cos) * scale, depth };
  }
  return { screen, c, focal, metres };
}

// Stable detail across frames, independent of screen position and camera orientation.
function noise(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function vertex(grid: HeightGrid, view: ReturnType<typeof projection>, x: number, y: number, range: number): Vertex {
  const z = heightAt(grid, x, y);
  const p = view.screen(x, y, z);
  const dx = (heightAt(grid, x + 1, y) - heightAt(grid, x - 1, y)) / (2 * view.metres);
  const dy = (heightAt(grid, x, y + 1) - heightAt(grid, x, y - 1)) / (2 * view.metres);
  const steep = Math.hypot(dx, dy);
  const light = clamp((.69 * dx + .52 * dy + .55) / Math.sqrt(steep * steep + 1), -.65, 1);
  const grain = noise((x + grid.left) * 2, (y + grid.top) * 2);
  const patch = Math.sin(x * .11 + y * .21) * Math.cos(y * .12 - x * .06);
  const rock = clamp(steep * 1.55 + (z - 1700) / 1500 + .28 * grain, 0, 1);
  const snow = clamp((z - 2610) / 440 - steep * 1.15 + grain * .3, 0, 1);
  const exposure = .76 + .48 * light + .14 * (grain - .5) + .09 * patch;
  const fog = clamp((p.depth / range - .9) * .17, 0, .87);
  function tint(meadow: number, stone: number, white: number, sky: number, sea: number) {
    const land = (meadow * (1 - rock) + stone * rock) * (1 - snow) + white * snow;
    return (z < .5 ? sea : land * exposure) * (1 - fog) + sky * fog;
  }
  return { ...p, r: tint(113, 161, 225, 190, 61), g: tint(143, 152, 234, 212, 131), b: tint(88, 132, 243, 224, 153) };
}

/** Software depth buffer for browsers without GPU acceleration. Interpolate
 * vertex light and height across each triangle instead of painting a flat map. */
function triangle(a: Vertex, b: Vertex, c: Vertex, image: ImageData, z: Float32Array) {
  const { width, height, data } = image;
  if (a.depth < 3 || b.depth < 3 || c.depth < 3) return;
  const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
  const right = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  if (left > right) return;
  const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)));
  const bottom = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y)));
  if (top > bottom) return;
  const ax = b.x - a.x, ay = b.y - a.y, bx = c.x - a.x, by = c.y - a.y;
  const det = ax * by - ay * bx;
  if (Math.abs(det) < .001) return;
  const du = by / det, dv = -ay / det;
  for (let y = top; y <= bottom; y++) {
    let u = ((left - a.x) * by - (y - a.y) * bx) / det;
    let v = ((y - a.y) * ax - (left - a.x) * ay) / det;
    for (let x = left; x <= right; x++, u += du, v += dv) {
      if (u < -.00001 || v < -.00001 || u + v > 1.00001) continue;
      const i = y * width + x;
      const w = 1 - u - v;
      const d = a.depth * w + b.depth * u + c.depth * v;
      if (d >= z[i]) continue;
      z[i] = d;
      const k = i * 4;
      data[k] = a.r * w + b.r * u + c.r * v;
      data[k + 1] = a.g * w + b.g * u + c.g * v;
      data[k + 2] = a.b * w + b.b * u + c.b * v;
    }
  }
}

function tree(g: CanvasRenderingContext2D, p: ScreenPoint, size: number, variant: number) {
  const { x, y } = p;
  const half = size * (.19 + variant * .13);
  g.fillStyle = '#13242140';
  g.beginPath();
  g.ellipse(x + half * .6, y, half * 1.5, half * .55, .28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = variant > .56 ? '#315d42' : '#1f4637';
  g.beginPath();
  g.moveTo(x, y - size);
  g.lineTo(x + half, y - 1);
  g.lineTo(x, y + half * .22);
  g.lineTo(x - half, y - 1);
  g.fill();
  g.fillStyle = variant > .56 ? '#5d8251' : '#416a45';
  g.beginPath();
  g.moveTo(x, y - size);
  g.lineTo(x - half, y - 1);
  g.lineTo(x + half * .1, y - size * .2);
  g.fill();
}

export function createScene(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d', { alpha: false })!;
  let pixels: ImageData, depths: Float32Array;
  return (grid: HeightGrid, camera: Camera, road: RoadVertex[], rider: GPS, heading: number,
    distance: number, others: GPS[]) => {
    const { width, height } = canvas;
    const { range } = camera;
    const view = projection(grid, camera, width, height);
    const { c, screen, focal, metres } = view;
    if (!pixels || pixels.width !== width || pixels.height !== height) {
      pixels = g.createImageData(width, height);
      depths = new Float32Array(width * height);
    }
    new Uint32Array(pixels.data.buffer).fill(0xffe0d4be);
    depths.fill(Infinity);
    const radius = Math.max(18, range * 3.9 / metres);
    const step = Math.max(.5, Math.ceil(radius / 68) / 2);
    const x0 = Math.floor(c.x / step) * step - Math.ceil(radius / step) * step;
    const y0 = Math.floor(c.y / step) * step - Math.ceil(radius / step) * step;
    let previous: Vertex[] = [];
    for (let y = y0; y <= c.y + radius; y += step) {
      const row: Vertex[] = [];
      for (let x = x0; x <= c.x + radius; x += step) {
        const a = vertex(grid, view, x, y, range);
        const j = row.length;
        if (j && previous.length) {
          triangle(previous[j - 1], previous[j], a, pixels, depths);
          triangle(previous[j - 1], row[j - 1], a, pixels, depths);
        }
        row.push(a);
      }
      previous = row;
    }
    g.putImageData(pixels, 0, 0);

    const visible = (p: ScreenPoint, tolerance: number) => {
      const x = Math.round(p.x), y = Math.round(p.y);
      return p.depth > 3 && x >= 0 && y >= 0 && x < width && y < height && p.depth <= depths[y * width + x] + tolerance;
    };
    // Small groups of stylised trees indicate scale. Positions are illustrative.
    const spacing = Math.max(11, Math.round(range / 110) * 2) / metres;
    const span = range * 1.55 / metres;
    const trees: Array<ScreenPoint & { size: number; variant: number }> = [];
    for (let i = Math.floor((c.x - span) / spacing); i <= (c.x + span) / spacing; i++) {
      for (let j = Math.floor((c.y - span) / spacing); j <= (c.y + span) / spacing; j++) {
        const n = noise(i, j);
        if (n > .48) continue;
        const x = (i + n) * spacing, y = (j + noise(j, i)) * spacing;
        if (Math.sin(x * .15 + y * .27) + Math.cos(x * .46 - y * .16) + n * 2 < 1.04) continue;
        const z = heightAt(grid, x, y);
        if (z <= 2 || z > 1850 + n * 620) continue;
        const p = screen(x, y, z);
        const size = (9 + n * 17) * focal / p.depth;
        if (size >= 3 && visible(p, 8)) trees.push({ ...p, size, variant: n * 2 });
      }
    }
    trees.sort((a, b) => b.depth - a.depth);
    for (const t of trees) tree(g, t, t.size, t.variant);

    const line: Array<ScreenPoint & { colour: string }> = [];
    for (const v of road) {
      if (Math.abs(v.x - c.x) > radius || Math.abs(v.y - c.y) > radius) {
        if (line.at(-1)?.colour) line.push({ x: 0, y: 0, depth: 0, colour: '' });
        continue;
      }
      const p = screen(v.x, v.y);
      line.push({ ...p, colour: !visible(p, 16) ? '' : v.distance < distance ? '#436675' : slopeColour(v.grade) });
    }
    g.lineJoin = g.lineCap = 'round';
    const pen = clamp(6 * focal / range, 5, 14);
    function stroke(width: number, colour?: string) {
      g.lineWidth = width;
      g.beginPath();
      let active = '';
      for (let i = 1; i < line.length; i++) {
        const p = line[i], last = line[i - 1];
        if (!p.colour || !last.colour) { active = ''; continue; }
        const ink = colour ?? p.colour;
        if (ink !== active) {
          g.stroke(); g.beginPath(); g.strokeStyle = active = ink;
          g.moveTo(last.x, last.y);
        }
        g.lineTo(p.x, p.y);
      }
      g.stroke();
    }
    stroke(pen + 5, '#263535bb');
    stroke(pen + 2, '#fff6db');
    stroke(pen);
    for (const gps of others) {
      const q = gridPoint(grid, gps), p = screen(q.x, q.y);
      if (!visible(p, 20)) continue;
      g.fillStyle = '#229aca'; g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(p.x, p.y, 6, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    const here = gridPoint(grid, rider);
    const pos = screen(here.x, here.y);
    if (pos.depth > 0) {
      g.save();
      g.translate(pos.x, pos.y);
      const turn = heading - camera.yaw;
      g.rotate(Math.atan2(Math.sin(turn), Math.cos(turn) * Math.sin(camera.tilt * rad)));
      g.scale(clamp(width / 1100, .9, 1.4), clamp(width / 1100, .9, 1.4));
      g.shadowColor = '#1119'; g.shadowBlur = 6; g.shadowOffsetY = 3;
      g.fillStyle = '#e0ff48'; g.strokeStyle = '#172828'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 12); g.lineTo(0, 7); g.lineTo(-12, 12);
      g.closePath(); g.stroke(); g.fill(); g.restore();
    }
  };
}
