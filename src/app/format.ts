import { locale, decimal } from './preferences';

export function duration(ms: number, precision = false) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return (seconds >= 3600 ? Math.floor(seconds / 3600) + ':' : '') +
    two(Math.floor(seconds / 60) % 60) + ':' + two(seconds % 60) +
    (precision ? (locale() === 'fr-FR' ? ',' : '.') + Math.floor(ms / 100) % 10 : '');
}

export function lengthLabel(m: number) {
  return m >= 1000 ? decimal(m / 1000, 2) + ' km' : Math.round(m) + ' m';
}

export function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
}
