/**
 * Elevation layer contracts (ride-engine-spec.md §5).
 *
 * The raw DEM (SRTM, Copernicus, OpenTopoData…) is out of scope; this layer
 * consumes point elevations and produces a usable, smoothed grade.
 */

import type { GeoPoint } from '@/ride-engine/types';

export interface ElevationProvider {
  /** Elevations (m) for a list of points; may be async (network / tiles). */
  sample(points: GeoPoint[]): Promise<number[]>;
}
