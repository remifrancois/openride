import { segmentTitle } from '@/app/display-names';
import { useTranslation } from '@/app/preferences';
import { useMemo } from 'react';
import { Flag, Users } from 'lucide-react';
import { useRiderStore } from '@/rider/rider-store';
import { sessionTimeAt, useRideStore } from '@/player/ride-store';
import { duration, lengthLabel } from '@/app/format';
import { useRaceStore } from '@/multiplayer/race-store';
import { leaderboard } from './segment-store';

export function SegmentsWidget() {
  const t = useTranslation();
  const { segments, totalDistanceM, useMock, rideState: s } = useRideStore();
  const offset = s.laps * totalDistanceM;
  const previous = segments.filter(segment => segment.endM <= s.distanceM).sort((a, b) => b.endM - a.endM)[0];
  const end = previous && sessionTimeAt(offset + previous.endM);
  const finished = end != null && s.elapsedMs - end < 6000;
  const active = segments.filter(seg => seg.startM <= s.distanceM && seg.endM > s.distanceM)
    .sort((a, b) => a.endM - b.endM)[0];
  const segment = finished ? previous : active ?? segments.find(seg => seg.startM > s.distanceM);
  const riderId = useRiderStore(s => s.user.id);
  const best = useMemo(() => segment && leaderboard(segment.id, useMock)
    .find(row => row.effort.userId === riderId)?.effort.timeMs, [segment, useMock, riderId]);
  if (!segment) return null;
  const start = sessionTimeAt(offset + segment.startM);
  const time = start == null ? null : (finished ? end : s.elapsedMs) - start;
  const left = (time == null ? segment.startM : segment.endM) - s.distanceM;
  return <aside className="live-card">
    <h3><Flag />{segmentTitle(t, segment)}</h3>
    <div className="split">
      <strong>{time == null ? t('In ') + lengthLabel(left) : duration(time, true)}</strong>
      <span>{finished ? t('Complete') : time == null ? lengthLabel(segment.distanceM) : lengthLabel(left) + t(' left')}</span>
    </div>
    {best != null && <small>{t('Best')} {duration(best, true)}
      {finished && time != null && (time < best ? t(' · New best') : ' · +' + duration(time - best, true))}</small>}
  </aside>;
}

export function Standings() {
  const t = useTranslation();
  const r = useRaceStore();
  if (!r.inRace) return null;
  const visible = r.standings.slice(Math.max(0, r.myPlace - 3), Math.max(5, r.myPlace + 2));
  return <aside className="live-card standings">
    <h3><Users />{r.transportKind === 'local' ? t('Local pacers') : t('Online')} · {r.myPlace} / {r.batchSize}</h3>
    {visible.map(({ place, peer, isSelf, gapM }) => <div className={isSelf ? 'lime split' : 'split'} key={peer.id}>
      <strong>{place}. {isSelf ? t('You') : peer.name}</strong>
      <span>{peer.finishMs ? duration(peer.finishMs, true) : place === 1 ? t('Leader') : '+' + lengthLabel(gapM)}</span>
    </div>)}
  </aside>;
}
