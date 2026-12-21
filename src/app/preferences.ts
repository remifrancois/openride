import { create } from 'zustand';
import { readString, writeString } from '@/lib/storage';
import { french } from './messages.fr';

export type Language = 'en' | 'fr';
export type Theme = 'dark' | 'light';
const LANG = 'openride-language';
const THEME = 'openride-theme';
const GPX_STREETS = 'openride-gpx-streets';

function preferredLanguage(): Language {
  const saved = readString(LANG);
  if (saved === 'en' || saved === 'fr') return saved;
  return typeof navigator !== 'undefined' && navigator.language?.startsWith('fr') ? 'fr' : 'en';
}

interface Preferences {
  language: Language;
  theme: Theme;
  gpxStreets: boolean;
  setGpxStreets: (show: boolean) => void;
  setLanguage: (language: Language) => void;
  setTheme: (theme: Theme) => void;
}

export const usePreferences = create<Preferences>(set => ({
  language: preferredLanguage(),
  gpxStreets: readString(GPX_STREETS) !== 'off',
  setGpxStreets(show) { writeString(GPX_STREETS, show ? 'on' : 'off'); set({ gpxStreets: show }); },
  theme: readString(THEME) === 'light' ? 'light' : 'dark',
  setLanguage(language) { writeString(LANG, language); set({ language }); },
  setTheme(theme) { writeString(THEME, theme); set({ theme }); },
}));

export function locale() {
  return usePreferences.getState().language === 'fr' ? 'fr-FR' : 'en-GB';
}

export function decimal(value: number, precision = 1) {
  const fixed = value.toFixed(precision).replace(/^-0(?=\.0+$|$)/, '0');
  return usePreferences.getState().language === 'fr' ? fixed.replace('.', ',') : fixed;
}

// Data from the protocol layer stays language independent until display.
// Preserve identifiers and numeric details reported by the trainer.
function inFrench(key: string): string {
  if (Object.hasOwn(french, key)) return french[key];
  const rejected = key.match(/^Trainer rejected (.+) \((.+)\)\.$/);
  if (rejected) return french['Trainer rejected '] + inFrench(rejected[1]) + ' (' + inFrench(rejected[2]) + ').';
  const timeout = key.match(/^Trainer did not confirm (.+)\. Reconnect the device\.$/);
  if (timeout) return french['Trainer did not confirm '] + inFrench(timeout[1]) + '. ' + french['Reconnect the device.'];
  const coast = key.match(/^Pedal to (.+) km\/h and wait for the coast signal\.$/);
  if (coast) return french['Pedal to {range} km/h and wait for the coast signal.'].replace('{range}', coast[1].replaceAll('.', ','));
  if (/^(Missing\/invalid attribute|Step \d+: invalid)/.test(key)) return french['Invalid workout settings.'];
  if (key.startsWith('Telemetry only. ')) return french['Telemetry only. '] + inFrench(key.slice(16));
  for (const prefix of ['Calibration OK', 'Trainer rejected FE-C command ', 'ANT+ adapter rejected command ',
    'Service returned HTTP ', 'Empty workout attribute ', 'ANT+ timeout waiting for ', 'On ', 'Step ']) {
    if (key.startsWith(prefix)) return (french[prefix] ?? french[prefix.trim()] + ' ') + key.slice(prefix.length);
  }
  return key;
}

type Fields = Record<string, string | number>;
function translator(language: Language) {
  return (key: string, fields?: Fields) => {
    const message = language === 'fr' ? inFrench(key) : key;
    return fields ? message.replace(/\{(\w+)\}/g, (original, name: string) => String(fields[name] ?? original)) : message;
  };
}

const dictionaries = { en: translator('en'), fr: translator('fr') };
export type Translate = ReturnType<typeof translator>;

export function useTranslation() {
  return dictionaries[usePreferences(s => s.language)];
}

export function translate(key: string, fields?: Fields) {
  return dictionaries[usePreferences.getState().language](key, fields);
}
