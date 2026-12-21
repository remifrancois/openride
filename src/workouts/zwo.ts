/**
 * .zwo (Zwift workout) importer.
 *
 * Parses the de-facto XML format: <SteadyState>, <IntervalsT>, <Warmup>,
 * <Cooldown>, <Ramp>, <FreeRide>. Power values are FTP fractions. Ramps are
 * subdivided into RAMP_SLICE_SEC ERG steps.
 *
 * The file is untrusted input: parsed with DOMParser (no code execution),
 * every numeric attribute is validated, and the result passes through
 * validateWorkout() clamps before it can reach the trainer.
 */

import { MAX_FTP_FRACTION, MAX_STEPS, MAX_TOTAL_SEC, validateWorkout, type Workout, type WorkoutStep } from './model';

const RAMP_SLICE_SEC = 30;

function num(el: Element, attr: string, fallback?: number): number {
  const raw = el.getAttribute(attr);
  if (raw != null && !raw.trim()) throw new Error('Empty workout attribute ' + attr);
  const v = raw === null ? NaN : Number(raw);
  if (Number.isFinite(v)) {
    if (attr.includes('Power') && (v < 0 || v > MAX_FTP_FRACTION)) throw new Error('Power must be a fraction of FTP between 0 and 3.');
    return v;
  }
  if (raw == null && fallback !== undefined) return fallback;
  throw new Error(`Missing/invalid attribute "${attr}" on <${el.tagName}>`);
}

function rampSteps(durationSec: number, fromFrac: number, toFrac: number, label: string): WorkoutStep[] {
  if (durationSec < 1 || durationSec > MAX_TOTAL_SEC || durationSec / RAMP_SLICE_SEC > MAX_STEPS) {
    throw new Error('Ramp duration is outside the supported range.');
  }
  const slices = Math.max(1, Math.round(durationSec / RAMP_SLICE_SEC));
  const sliceSec = durationSec / slices;
  const steps: WorkoutStep[] = [];
  for (let i = 0; i < slices; i++) {
    const f = slices === 1 ? 0.5 : i / (slices - 1);
    steps.push({
      durationSec: Math.round(sliceSec * (i + 1)) - Math.round(sliceSec * i),
      target: { type: 'ftp-fraction', value: fromFrac + (toFrac - fromFrac) * f },
      label,
    });
  }
  return steps;
}

/** Parse .zwo XML text into a validated Workout. Throws with a readable message. */
export function parseZwo(xml: string, fallbackName = 'Imported workout'): Workout {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported workout XML.');
  if (xml.length > 1_000_000) throw new Error('Workout file too large');
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Not a valid .zwo (XML parse error)');

  const root = doc.querySelector('workout_file');
  if (!root) throw new Error('Not a .zwo file (missing <workout_file>)');

  const name = root.querySelector('name')?.textContent?.trim() || fallbackName;
  const description = root.querySelector('description')?.textContent?.trim() || undefined;
  const workoutEl = root.querySelector('workout');
  if (!workoutEl) throw new Error('Missing <workout> element');

  const steps: WorkoutStep[] = [];
  for (const el of Array.from(workoutEl.children)) {
    if (steps.length >= MAX_STEPS) throw new Error('Too many workout steps.');
    switch (el.tagName) {
      case 'SteadyState':
        steps.push({
          durationSec: num(el, 'Duration'),
          target: { type: 'ftp-fraction', value: num(el, 'Power') },
          label: 'Steady',
        });
        break;
      case 'Warmup':
      case 'Cooldown':
      case 'Ramp': {
        const from = num(el, 'PowerLow', 0.5);
        const to = num(el, 'PowerHigh', 0.75);
        steps.push(...rampSteps(num(el, 'Duration'), from, to, el.tagName));
        break;
      }
      case 'IntervalsT': {
        const repeat = num(el, 'Repeat');
        if (!Number.isInteger(repeat) || repeat <= 0 || steps.length + repeat * 2 > MAX_STEPS) {
          throw new Error('Invalid interval repeat count.');
        }
        const onSec = num(el, 'OnDuration');
        const offSec = num(el, 'OffDuration');
        const onPower = num(el, 'OnPower');
        const offPower = num(el, 'OffPower');
        for (let i = 0; i < repeat; i++) {
          steps.push({ durationSec: onSec, target: { type: 'ftp-fraction', value: onPower }, label: `On ${i + 1}/${repeat}` });
          steps.push({ durationSec: offSec, target: { type: 'ftp-fraction', value: offPower }, label: 'Off' });
        }
        break;
      }
      case 'FreeRide':
        steps.push({ durationSec: num(el, 'Duration'), target: null, label: 'Free ride' });
        break;
      default:
        // Unknown block (textevent etc.) — ignore, never fail the import.
        break;
    }
  }

  return validateWorkout({ id: `zwo-${Date.now().toString(36)}`, name, description, steps });
}
