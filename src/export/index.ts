/**
 * Activity export — GPX / TCX / FIT writers + browser download trigger.
 */

import type { Activity } from '@/models/types';
import { activityToGpx } from './gpx';
import { activityToTcx } from './tcx';
import { activityToFit } from './fit';

export { activityToGpx } from './gpx';
export { activityToTcx } from './tcx';
export { activityToFit, fitCrc, toSemicircles, FIT_EPOCH_OFFSET_S } from './fit';

export type ExportFormat = 'gpx' | 'tcx' | 'fit';

function safeFilename(title: string): string {
  return title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'ride';
}

/** Build the export blob + filename for an activity. */
export function buildExport(activity: Activity, format: ExportFormat): { blob: Blob; filename: string } {
  const base = `${safeFilename(activity.title)}-${activity.startedAt.slice(0, 10)}`;
  switch (format) {
    case 'gpx':
      return { blob: new Blob([activityToGpx(activity)], { type: 'application/gpx+xml' }), filename: `${base}.gpx` };
    case 'tcx':
      return {
        blob: new Blob([activityToTcx(activity)], { type: 'application/vnd.garmin.tcx+xml' }),
        filename: `${base}.tcx`,
      };
    case 'fit': {
      const bytes = activityToFit(activity);
      // Copy into a fresh ArrayBuffer-backed view for the Blob (satisfies TS BlobPart).
      return { blob: new Blob([bytes.slice().buffer], { type: 'application/octet-stream' }), filename: `${base}.fit` };
    }
  }
}

/** Trigger a browser download of the given activity in the requested format. */
export function downloadActivity(activity: Activity, format: ExportFormat): void {
  const { blob, filename } = buildExport(activity, format);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
