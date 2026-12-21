import { describe, it, expect } from 'vitest';
import { detectTrainerBrand, DEFAULT_BRAND, BRAND_NAME_PREFIXES, SUPPORTED_TRAINER_BRANDS } from './brands';

describe('detectTrainerBrand', () => {
  it('detects Wahoo KICKR', () => {
    const b = detectTrainerBrand('KICKR CORE 1234');
    expect(b.brand).toBe('Wahoo');
    expect(b.maxGradePercent).toBe(20);
  });

  it('detects Tacx NEO with a high grade ceiling', () => {
    const b = detectTrainerBrand('Tacx NEO 2T Smart');
    expect(b.brand).toBe('Garmin / Tacx');
    expect(b.maxGradePercent).toBe(25);
  });

  it('detects Elite / Zwift / Saris / JetBlack / Wattbike', () => {
    expect(detectTrainerBrand('Direto XR').brand).toBe('Elite');
    expect(detectTrainerBrand('Zwift Hub').brand).toBe('Zwift');
    expect(detectTrainerBrand('Saris H3').brand).toBe('Saris');
    expect(detectTrainerBrand('JetBlack VOLT').brand).toBe('JetBlack');
    expect(detectTrainerBrand('Wattbike ATOM').brand).toBe('Wattbike');
  });

  it('is case-insensitive', () => {
    expect(detectTrainerBrand('kickr bike').brand).toBe('Wahoo');
  });

  it('falls back to a generic FTMS brand for unknown names', () => {
    expect(detectTrainerBrand('Unknown Trainer 9000')).toEqual(DEFAULT_BRAND);
    expect(detectTrainerBrand(undefined)).toEqual(DEFAULT_BRAND);
  });

  it('exposes name prefixes and brand list for discovery/enumeration', () => {
    expect(BRAND_NAME_PREFIXES).toContain('KICKR');
    expect(BRAND_NAME_PREFIXES).toContain('NEO');
    expect(SUPPORTED_TRAINER_BRANDS.length).toBeGreaterThanOrEqual(10);
  });
});


describe('detectTrainerBrand — extended market coverage', () => {
  it('detects budget and indoor-bike brands', () => {
    expect(detectTrainerBrand('ThinkRider X7 Pro').brand).toBe('ThinkRider');
    expect(detectTrainerBrand('CYCPLUS T2').brand).toBe('Cycplus');
    expect(detectTrainerBrand('BKOOL Smart Pro 2').brand).toBe('BKOOL');
    expect(detectTrainerBrand('Xplova NOZA S').brand).toBe('Xplova');
    expect(detectTrainerBrand('SCHWINN IC4').brand).toBe('Schwinn / BowFlex');
    expect(detectTrainerBrand('PM5 430123456').brand).toBe('Concept2');
  });

  it('caps the BikeErg to grade 0 (manual damper, no SIM)', () => {
    expect(detectTrainerBrand('PM5 430123456').maxGradePercent).toBe(0);
  });
});
