/**
 * TCX (Training Center XML) export — Biking activity with one lap; trackpoints
 * carry position, altitude, distance, HR, cadence and Watts (ns3 TPX).
 */

import type { Activity } from '@/models/types';
import { escapeXml } from './gpx';

export function activityToTcx(activity: Activity): string {
  const startIso = new Date(activity.startedAt).toISOString();
  const start = new Date(activity.startedAt).getTime();

  const points = activity.samples
    .map((s) => {
      const time = new Date(start + s.t).toISOString();
      const hr =
        s.heartRateBpm !== undefined
          ? `\n            <HeartRateBpm><Value>${Math.round(s.heartRateBpm)}</Value></HeartRateBpm>`
          : '';
      const cad = s.cadenceRpm !== undefined ? `\n            <Cadence>${Math.round(s.cadenceRpm)}</Cadence>` : '';
      return `          <Trackpoint>
            <Time>${time}</Time>
            <Position>
              <LatitudeDegrees>${s.position.lat.toFixed(7)}</LatitudeDegrees>
              <LongitudeDegrees>${s.position.lon.toFixed(7)}</LongitudeDegrees>
            </Position>
            <AltitudeMeters>${s.elevationM.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${(s.km * 1000).toFixed(1)}</DistanceMeters>${hr}${cad}
            <Extensions><ns3:TPX><ns3:Watts>${Math.round(s.watts)}</ns3:Watts></ns3:TPX></Extensions>
          </Trackpoint>`;
    })
    .join('\n');

  const sum = activity.summary;
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase
  xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${startIso}</Id>
      <Lap StartTime="${startIso}">
        <TotalTimeSeconds>${(sum.durationMs / 1000).toFixed(1)}</TotalTimeSeconds>
        <DistanceMeters>${(sum.distanceKm * 1000).toFixed(1)}</DistanceMeters>
        <MaximumSpeed>${(sum.maxSpeedKmh / 3.6).toFixed(2)}</MaximumSpeed>
        <Calories>${Math.round(sum.caloriesKcal)}</Calories>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${points}
        </Track>
        <Extensions>
          <ns3:LX>
            <ns3:AvgWatts>${Math.round(sum.avgPowerW)}</ns3:AvgWatts>
            <ns3:MaxWatts>${Math.round(sum.maxPowerW)}</ns3:MaxWatts>
          </ns3:LX>
        </Extensions>
      </Lap>
      <Notes>${escapeXml(activity.title)} — OpenRide</Notes>
    </Activity>
  </Activities>
</TrainingCenterDatabase>
`;
}
