import type { Workout, WorkoutStep } from './model';

export const ZONES = ['Recovery', 'Endurance', 'Tempo', 'Sweet Spot', 'Threshold', 'Over-Unders', 'VO2 Max', 'Anaerobic', 'FTP tests'] as const;
export type Zone = typeof ZONES[number];

export const RAMP_ID = 'builtin-ramp-20';
export const RAMP_WARMUP_SEC = 300;
export const FTP20_ID = 'builtin-ftp-20';
export const FTP20_START = 20 * 60;
export const FTP20_DURATION = 20 * 60;
export function isAssessment(id: string) { return id === RAMP_ID || id === FTP20_ID; }

function block(durationSec: number, percent: number, label: string): WorkoutStep {
  return { durationSec, target: { type: 'ftp-fraction', value: percent / 100 }, label };
}

function session(id: string, name: string, zone: Zone, work: WorkoutStep[], warm = 600, cool = 300): Workout {
  return { id: 'builtin-' + id, name, zone,
    steps: [block(warm, zone === 'Recovery' ? 42 : 55, 'Warm up'), ...work, block(cool, 42, 'Cool down')] };
}

function repeat(count: number, set: WorkoutStep[], rest: number): WorkoutStep[] {
  return Array.from({ length: count }, (_, i) =>
    i && rest ? [block(rest, 50, 'Recover'), ...set] : set).flat();
}

function efforts(zone: Zone, id: string, name: string, count: number, seconds: number,
  percent: number, rest: number, warm = 600, cool = 300) {
  return session(id, name, zone, repeat(count, [block(seconds, percent, zone)], rest), warm, cool);
}

function alternate(id: string, name: string, sets: number, cycles: number,
  below: number, above: number, recovery: number) {
  const pattern = [block(below, 93, 'Under'), block(above, 107, 'Over')];
  return session(id, name, 'Over-Unders', repeat(sets, repeat(cycles, pattern, 0), recovery));
}

const ftp20: Workout = {
  id: FTP20_ID, name: '20-minute FTP test', zone: 'FTP tests',
  description: 'Warm up and complete a primer, then ride 20 minutes at your best steady power without ERG. Cool down for 5 minutes.',
  steps: [
    block(300, 55, 'Warm up'), block(300, 70, 'Endurance'), block(300, 105, 'Primer'),
    block(300, 50, 'Recover'), { durationSec: FTP20_DURATION, target: null, label: '20-minute effort' },
    block(300, 45, 'Cool down'),
  ],
};

function endurance(id: string, name: string, duration: number, effort: number, description: string): Workout {
  return {
    id, name, description, zone: effort < .55 ? 'Recovery' : 'Endurance',
    steps: [
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.45 }, label: 'Warm up' },
      { durationSec: duration - 600, target: { type: 'ftp-fraction', value: effort }, label: 'Steady' },
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.4 }, label: 'Cool down' },
    ],
  };
}

/** The ramp uses fixed watts. All other built-ins scale with the rider's FTP. */
export const BUILTIN_WORKOUTS: Workout[] = [
  {
    id: RAMP_ID, zone: 'FTP tests', name: 'Ramp FTP test',
    description: 'Warm up for 5 min, then increase by 20 W each minute. Finish to see your estimated FTP.',
    steps: [
      { durationSec: RAMP_WARMUP_SEC, target: { type: 'watts', value: 80 }, label: 'Warm up' },
      ...Array.from({ length: 41 }, (_, i): WorkoutStep => ({
        durationSec: 60, target: { type: 'watts', value: 100 + 20 * i }, label: 'Ramp',
      })),
    ],
  },
  {
    id: 'builtin-base-20', zone: 'Endurance',
    name: 'Endurance 20',
    description: 'A gentle warm-up, 12 minutes at 65% FTP and an easy spin to finish.',
    steps: [
      { durationSec: 240, target: { type: 'ftp-fraction', value: 0.45 }, label: 'Warm up' },
      { durationSec: 720, target: { type: 'ftp-fraction', value: 0.65 }, label: 'Endurance' },
      { durationSec: 240, target: { type: 'ftp-fraction', value: 0.4 }, label: 'Cool down' },
    ],
  },
  {
    id: 'builtin-sweetspot-3x10', zone: 'Sweet Spot',
    name: 'Sweet Spot 3×10',
    description: '3 × 10 min at 90% FTP with 5 min recoveries.',
    steps: [
      { durationSec: 600, target: { type: 'ftp-fraction', value: 0.55 }, label: 'Warm up' },
      { durationSec: 600, target: { type: 'ftp-fraction', value: 0.9 }, label: 'Sweet spot 1' },
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.5 }, label: 'Recover' },
      { durationSec: 600, target: { type: 'ftp-fraction', value: 0.9 }, label: 'Sweet spot 2' },
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.5 }, label: 'Recover' },
      { durationSec: 600, target: { type: 'ftp-fraction', value: 0.9 }, label: 'Sweet spot 3' },
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.5 }, label: 'Recover' },
      { durationSec: 300, target: { type: 'ftp-fraction', value: 0.45 }, label: 'Cool down' },
    ],
  },
  {
    id: 'builtin-vo2-5x3', zone: 'VO2 Max',
    name: 'VO2 Max 5×3',
    description: '5 × 3 min at 115% FTP with 3 min recoveries.',
    steps: [
      { durationSec: 600, target: { type: 'ftp-fraction', value: 0.55 }, label: 'Warm up' },
      ...Array.from({ length: 5 }, (_, i) => [
        { durationSec: 180, target: { type: 'ftp-fraction', value: 1.15 }, label: `VO2 ${i + 1}` } as WorkoutStep,
        { durationSec: 180, target: { type: 'ftp-fraction', value: 0.45 }, label: 'Recover' } as WorkoutStep,
      ]).flat(),
      { durationSec: 420, target: { type: 'ftp-fraction', value: 0.45 }, label: 'Cool down' },
    ],
  },
  endurance('builtin-hour', 'Endurance hour', 3600, 0.65, 'Steady riding at 65% FTP between two easy spins.'),
  endurance('builtin-recovery', 'Recovery spin', 1800, 0.5, 'An easy half hour with 20 min at 50% FTP.'),
  ftp20,

  efforts('Recovery', 'spin15', 'Leg loosener', 1, 540, 47, 0, 180, 180),
  efforts('Recovery', 'spin25', 'Easy reset', 2, 450, 52, 120, 240, 240),
  session('spin40', 'Recovery waves', 'Recovery', repeat(3, [block(360, 52, 'Easy'), block(240, 45, 'Relax')], 0), 300),

  efforts('Endurance', 'base30', 'Endurance 30', 1, 1200, 62, 0, 300),
  efforts('Endurance', 'base45', 'Endurance 45', 1, 1800, 70, 0),
  session('base-steps', 'Aerobic staircase', 'Endurance', [60, 65, 70, 75, 65].map(p => block(480, p, 'Endurance'))),
  efforts('Endurance', 'base75', 'Endurance 75', 3, 1080, 73, 180),
  efforts('Endurance', 'base90', 'Long aerobic ride', 1, 4500, 68, 0),
  session('base120', 'Two-hour base', 'Endurance', repeat(3, [block(1500, 67, 'Endurance'), block(600, 74, 'Endurance')], 0)),

  efforts('Tempo', 'tempo-2x8', 'Tempo 2×8', 2, 480, 80, 240, 300),
  efforts('Tempo', 'tempo-3x8', 'Tempo 3×8', 3, 480, 82, 180),
  efforts('Tempo', 'tempo-2x15', 'Tempo 2×15', 2, 900, 85, 300),
  session('tempo-ladder', 'Tempo pyramid', 'Tempo', [77, 81, 85, 81, 77].map(p => block(360, p, 'Tempo'))),
  efforts('Tempo', 'tempo-3x15', 'Tempo 3×15', 3, 900, 83, 300),
  efforts('Tempo', 'tempo-long', 'Sustained tempo', 1, 2400, 80, 0),

  efforts('Sweet Spot', 'ss-2x6', 'Sweet Spot 2×6', 2, 360, 88, 180),
  efforts('Sweet Spot', 'ss-3x8', 'Sweet Spot 3×8', 3, 480, 90, 180),
  efforts('Sweet Spot', 'ss-4x8', 'Sweet Spot 4×8', 4, 480, 94, 240),
  efforts('Sweet Spot', 'ss-2x15', 'Sweet Spot 2×15', 2, 900, 92, 300),
  efforts('Sweet Spot', 'ss-2x20', 'Sweet Spot 2×20', 2, 1200, 90, 360),
  session('ss-progression', 'Sweet Spot progression', 'Sweet Spot',
    [88, 90, 92, 94].map(p => block(420, p, 'Sweet Spot'))),

  efforts('Threshold', 'threshold-3x5', 'Threshold 3×5', 3, 300, 98, 180),
  efforts('Threshold', 'threshold-4x6', 'Threshold 4×6', 4, 360, 100, 180),
  efforts('Threshold', 'threshold-3x8', 'Threshold 3×8', 3, 480, 102, 240),
  efforts('Threshold', 'threshold-2x12', 'Threshold 2×12', 2, 720, 100, 300),
  efforts('Threshold', 'threshold-3x10', 'Threshold 3×10', 3, 600, 99, 300),
  efforts('Threshold', 'threshold-2x20', 'Threshold 2×20', 2, 1200, 98, 420),

  alternate('ou-2x6', 'Over-Unders 2×6', 2, 2, 120, 60, 240),
  alternate('ou-3x8', 'Over-Unders 3×8', 3, 4, 90, 30, 240),
  alternate('ou-3x9', 'Over-Unders 3×9', 3, 3, 120, 60, 300),
  alternate('ou-4x10', 'Over-Unders 4×10', 4, 5, 60, 60, 300),
  alternate('ou-3x12', 'Over-Unders 3×12', 3, 4, 120, 60, 360),

  efforts('VO2 Max', 'vo2-6x1', 'VO2 Max 6×1', 6, 60, 120, 120),
  efforts('VO2 Max', 'vo2-8x90', 'VO2 Max 8×90 s', 8, 90, 118, 90),
  efforts('VO2 Max', 'vo2-6x2', 'VO2 Max 6×2', 6, 120, 117, 120),
  efforts('VO2 Max', 'vo2-4x4', 'VO2 Max 4×4', 4, 240, 112, 240),
  efforts('VO2 Max', 'vo2-5x5', 'VO2 Max 5×5', 5, 300, 108, 300),
  session('vo2-micro', 'VO2 Max 30/30', 'VO2 Max', repeat(3,
    repeat(8, [block(30, 120, 'VO2 Max'), block(30, 55, 'Recover')], 0), 240)),

  efforts('Anaerobic', 'sprint-6', 'Sprints 6×10 s', 6, 10, 170, 170),
  efforts('Anaerobic', 'sprint-8', 'Sprints 8×15 s', 8, 15, 160, 165),
  efforts('Anaerobic', 'sprint-10', 'Attacks 10×30 s', 10, 30, 140, 90),
  efforts('Anaerobic', 'sprint-45', 'Attacks 6×45 s', 6, 45, 130, 195),
  session('sprint-sets', 'Repeated attacks', 'Anaerobic', repeat(2,
    repeat(6, [block(20, 150, 'Sprint'), block(40, 50, 'Recover')], 0), 300)),
];
