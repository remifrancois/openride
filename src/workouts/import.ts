import { generateId } from '@/lib/id';
import { MAX_FTP_FRACTION, MAX_STEPS, MAX_STEP_SEC, MAX_TOTAL_SEC, MAX_WATTS,
  validateWorkout, type Workout, type WorkoutStep } from './model';
import { parseZwo } from './zwo';

const formatError = 'Use a .zwo, .mrc or .erg workout file.';
const invalid = 'Invalid workout data. Check times, units and power values.';

/** MRC uses percent FTP. ERG uses absolute watts. A repeated timestamp is
 * an instantaneous change. Interpolate ramps at 30 s or better, preserving time. */
export function parseWorkout(text: string, fileName: string): Workout {
  if (text.length > 1_000_000) throw Error('Workout exceeds 1 MB.');
  if (!/\.(mrc|erg|zwo)$/i.test(fileName)) throw Error(formatError);
  const name = fileName.slice(0, -4).trim() || 'Imported workout';
  if (/\.zwo$/i.test(fileName)) return { ...parseZwo(text, name), id: generateId('zwo') };
  const relative = /\.mrc$/i.test(fileName);
  const type = relative ? 'ftp-fraction' : 'watts';
  const lines = text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
  const begin = lines.findIndex(line => /^\[course data\]$/i.test(line));
  const end = lines.findIndex(line => /^\[end course data\]$/i.test(line));
  if (begin < 0 || end <= begin + 2) throw Error(invalid);
  const header = lines.slice(0, begin);
  const units = header.find(line => /^minutes\b/i.test(line));
  if (units && !(relative ? /^minutes\s+(?:percent|%)$/i : /^minutes\s+watts$/i).test(units)) throw Error(invalid);
  const description = header.find(line => /^description\s*=/i.test(line))?.split('=').slice(1).join('=').trim();
  const steps: WorkoutStep[] = [];
  let last = 0, power = 0;
  for (let index = begin + 1; index < end; index++) {
    const line = lines[index];
    const row = /^((?:\d+(?:\.\d*)?|\.\d+))\s+((?:\d+(?:\.\d*)?|\.\d+))(%?)$/.exec(line);
    if (!row || (row[3] && !relative)) throw Error(invalid);
    const time = Math.round(Number(row[1]) * 60);
    const next = Number(row[2]) / (relative ? 100 : 1);
    if (time < last || time > MAX_TOTAL_SEC || (index === begin + 1 && time !== 0) ||
        next > (relative ? MAX_FTP_FRACTION : MAX_WATTS)) throw Error(invalid);
    const length = time - last;
    const slices = Math.ceil(length / (power === next ? MAX_STEP_SEC : 30));
    if (steps.length + slices > MAX_STEPS) throw Error('Too many workout steps.');
    for (let i = 0; i < slices; i++) {
      const from = Math.round(length * i / slices);
      const to = Math.round(length * (i + 1) / slices);
      const value = power + (next - power) * ((from + to) / (2 * length));
      steps.push({ durationSec: to - from, target: { type, value }, label: power === next ? 'Steady' : 'Ramp' });
    }
    last = time;
    power = next;
  }
  return validateWorkout({ id: generateId('import'), name, description, steps });
}
