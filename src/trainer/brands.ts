/**
 * Trainer brand detection & quirks.
 *
 * OpenRide is protocol-first (any FTMS device works), but different brands have
 * different resistance ranges and behaviours. We detect the brand from the BLE
 * advertised name and apply per-brand capabilities (e.g. max simulated grade)
 * on connect. This also broadens BLE discovery so brand devices that advertise a
 * recognisable name are offered in the chooser.
 */

export interface TrainerBrandInfo {
  brand: string;
  maxGradePercent: number;
  notes?: string;
}

interface BrandRule {
  brand: string;
  prefixes: string[];
  maxGradePercent: number;
  notes?: string;
}

/** Brand rules matched (case-insensitive) against the device name. */
export const BRAND_RULES: BrandRule[] = [
  { brand: 'Wahoo', prefixes: ['KICKR', 'WAHOO'], maxGradePercent: 20, notes: 'Prefer BLE for install-free connect; KICKR BIKE tilts to 25%.' },
  { brand: 'Garmin / Tacx', prefixes: ['TACX', 'NEO', 'FLUX', 'FLOW'], maxGradePercent: 25, notes: 'NEO simulates descents & road feel; no calibration needed.' },
  { brand: 'Elite', prefixes: ['ELITE', 'DIRETO', 'SUITO', 'JUSTO', 'NERO', 'ZUMO', 'TUO', 'AVANTI'], maxGradePercent: 24, notes: 'Some models need spindown calibration.' },
  { brand: 'Zwift', prefixes: ['ZWIFT', 'HUB'], maxGradePercent: 16, notes: 'Hub One / Cog uses virtual shifting.' },
  { brand: 'Saris', prefixes: ['SARIS', 'H3', 'HAMMER', 'MAGNUS'], maxGradePercent: 20 },
  { brand: 'JetBlack', prefixes: ['JETBLACK', 'VOLT', 'VICTORY'], maxGradePercent: 24, notes: 'VICTORY self-calibrates.' },
  { brand: 'Magene', prefixes: ['MAGENE', 'GRAVAT'], maxGradePercent: 18 },
  { brand: 'Wattbike', prefixes: ['WATTBIKE', 'ATOM'], maxGradePercent: 25, notes: 'Smart bike; electronic shifting.' },
  { brand: 'Kinetic', prefixes: ['KINETIC', 'INRIDE'], maxGradePercent: 20, notes: 'Control depends on control-unit firmware.' },
  { brand: 'Van Rysel / Decathlon', prefixes: ['VAN RYSEL', 'DECATHLON', 'D100', 'D500', 'D900'], maxGradePercent: 20, notes: 'D100 compresses steep gradients.' },
  { brand: 'Technogym', prefixes: ['TECHNOGYM'], maxGradePercent: 20 },
  { brand: 'Stages', prefixes: ['STAGES', 'SB20'], maxGradePercent: 25, notes: 'SB20 smart bike.' },
  { brand: 'ThinkRider', prefixes: ['THINKRIDER', 'THINK RIDER'], maxGradePercent: 15, notes: 'Budget direct drives; FTMS control.' },
  { brand: 'Cycplus', prefixes: ['CYCPLUS'], maxGradePercent: 15 },
  { brand: 'BKOOL', prefixes: ['BKOOL'], maxGradePercent: 8, notes: 'Wheel-on; compressed gradients.' },
  { brand: 'Xplova', prefixes: ['XPLOVA', 'NOZA'], maxGradePercent: 15 },
  { brand: 'Minoura', prefixes: ['MINOURA', 'KAGURA'], maxGradePercent: 5, notes: 'Partial FTMS on recent control units.' },
  { brand: 'Schwinn / BowFlex', prefixes: ['SCHWINN', 'BOWFLEX'], maxGradePercent: 10, notes: 'Indoor bikes; telemetry-focused FTMS (often no SIM).' },
  { brand: 'Concept2', prefixes: ['PM5', 'CONCEPT2', 'BIKEERG'], maxGradePercent: 0, notes: 'BikeErg PM5: power/cadence broadcast; damper is manual (no SIM control).' },
];

export const DEFAULT_BRAND: TrainerBrandInfo = {
  brand: 'Generic FTMS',
  maxGradePercent: 20,
};

/** Detect a trainer's brand + quirks from its advertised name. */
export function detectTrainerBrand(name: string | undefined | null): TrainerBrandInfo {
  if (!name) return DEFAULT_BRAND;
  const upper = name.toUpperCase();
  for (const rule of BRAND_RULES) {
    if (rule.prefixes.some((p) => upper.includes(p))) {
      return { brand: rule.brand, maxGradePercent: rule.maxGradePercent, notes: rule.notes };
    }
  }
  return DEFAULT_BRAND;
}

/** Distinct BLE name prefixes across all brands (for requestDevice filters). */
export const BRAND_NAME_PREFIXES: string[] = Array.from(
  new Set(BRAND_RULES.flatMap((r) => r.prefixes)),
);

/** Brand names for display/enumeration. */
export const SUPPORTED_TRAINER_BRANDS: string[] = Array.from(
  new Set(BRAND_RULES.map((r) => r.brand)),
);
