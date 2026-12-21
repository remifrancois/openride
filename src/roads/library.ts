import type { RouteDescriptor } from '@/player/demo-routes';
import catalog from './catalog.json';

export const countries = {
  AT: 'Austria', BE: 'Belgium', CO: 'Colombia', FR: 'France', IT: 'Italy', JP: 'Japan',
  NL: 'Netherlands', NO: 'Norway', PT: 'Portugal', SI: 'Slovenia', ZA: 'South Africa',
  ES: 'Spain', CH: 'Switzerland', GB: 'United Kingdom', US: 'United States',
} as const;
export type Country = keyof typeof countries;
export type Road = Omit<typeof catalog[number], 'country' | 'type'> & {
  country: Country; type: 'Climb' | 'Loop' | 'A to B';
};
export const roads = catalog as Road[];
export const roadById = new Map(roads.map(r => [r.id, r]));
const tracks = import.meta.glob<number[][]>('./tracks/*.json', { import: 'default' });

/** A small catalog drives search and previews. Only load a full trace on selection. */
export async function readRoad(id: string): Promise<RouteDescriptor> {
  const road = roadById.get(id);
  if (!road) throw Error('Road not found.');
  const data = await tracks['./tracks/' + id.slice(5) + '.json']();
  return {
    id, name: road.name, location: road.region + ', ' + countries[road.country],
    type: road.type, country: road.country, source: 'demo', terrain: 'bundled',
    loop: road.type === 'Loop', points: data.map(([lon, lat]) => ({ lon, lat })),
    elevations: data.map(row => row[2]),
  };
}

export const flag = (id: Country) => String.fromCodePoint(...[...id].map(c => 127397 + c.charCodeAt(0)));
export const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();
