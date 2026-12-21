/**
 * GPX 1.1 export — track with elevation, time, and the Garmin TrackPointExtension
 * (heart rate, cadence) plus <power> (understood by Strava & intervals.icu).
 */

import type { Activity } from '@/models/types';

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function activityToGpx(activity: Activity): string {
  const start = new Date(activity.startedAt).getTime();
  const points = activity.samples
    .map((s) => {
      const time = new Date(start + s.t).toISOString();
      const ext: string[] = [];
      if (s.heartRateBpm !== undefined) ext.push(`<gpxtpx:hr>${Math.round(s.heartRateBpm)}</gpxtpx:hr>`);
      if (s.cadenceRpm !== undefined) ext.push(`<gpxtpx:cad>${Math.round(s.cadenceRpm)}</gpxtpx:cad>`);
      const tpx = ext.length ? `<gpxtpx:TrackPointExtension>${ext.join('')}</gpxtpx:TrackPointExtension>` : '';
      return [
        `      <trkpt lat="${s.position.lat.toFixed(7)}" lon="${s.position.lon.toFixed(7)}">`,
        `        <ele>${s.elevationM.toFixed(1)}</ele>`,
        `        <time>${time}</time>`,
        `        <extensions>${tpx}<power>${Math.round(s.watts)}</power></extensions>`,
        '      </trkpt>',
      ].join('\n');
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="OpenRide"
  xmlns="http://www.topografix.com/GPX/1/1"
  xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata>
    <name>${escapeXml(activity.title)}</name>
    <time>${new Date(activity.startedAt).toISOString()}</time>
  </metadata>
  <trk>
    <name>${escapeXml(activity.title)}</name>
    <type>VirtualRide</type>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>
`;
}
