import type { GeoPoint } from '@/ride-engine/types';
import type { ActivityContext, StoredRoute } from '@/models/types';
import alpe from './courses/alpe.json';
import park from './courses/central-park.json';
import coastal from './courses/coastal.json';
import annecy from './courses/annecy.json';
import rotterdam from './courses/rotterdam.json';

import type { Country } from '@/roads/library';
export type { Country };

export interface RouteDescriptor {
  country?: Country;
  itinerary?: StoredRoute['itinerary'];
  id: string;
  name: string;
  location: string;
  loop: boolean;
  points: GeoPoint[];
  elevations?: number[];
  source?: StoredRoute['source'];
  terrain?: ActivityContext['terrain'];
  type?: 'Climb' | 'Rolling' | 'Sprint' | 'Flat' | 'Loop' | 'A to B';
}

function course(
  id: string, name: string, location: string, country: Country, type: RouteDescriptor['type'], data: number[][],
): RouteDescriptor {
  return {
    id, name, location, country, type,
    source: 'demo',
    terrain: 'bundled',
    loop: type === 'Loop',
    points: data.map(([lon, lat]) => ({ lon, lat })),
    elevations: data.map(p => p[2]),
  };
}

/** Original traces, data credits and license are in courses/README.md. */
export const DEMO_ROUTES: RouteDescriptor[] = [
  course('alpe', "Alpe d’Huez", 'Isère, France', 'FR', 'Climb', alpe),
  course('central-park', 'Central Park Loop', 'New York, USA', 'US', 'Loop', park),
  course('coastal', 'Big Sur Coast', 'California, USA', 'US', 'Rolling', coastal),
  course('annecy', 'Lac d’Annecy', 'Haute-Savoie, France', 'FR', 'Flat', annecy),
  course('rotterdam', 'Maas Sprint', 'Rotterdam, Netherlands', 'NL', 'Sprint', rotterdam),
];

export function savedCourse(route: StoredRoute): RouteDescriptor {
  return { ...route, location: route.location ?? (route.source === 'gpx-import' ? 'GPX track' : 'Saved route') };
}
