import { useMemo, useState } from 'react';
import { Check, Mountain, Route, Search } from 'lucide-react';
import { decimal, locale, useTranslation } from '@/app/preferences';
import { useRideStore } from '@/player/ride-store';
import { countries, flag, normalize, roads, type Country } from './library';

export function FamousRoads({ close }: { close?: () => void }) {
  const t = useTranslation();
  const [query, search] = useState('');
  const [country, filter] = useState('');
  const active = useRideStore(s => s.routeId);
  const loading = useRideStore(s => s.loadingRoute);
  const error = useRideStore(s => s.routeError);
  const order = useMemo(() => (Object.keys(countries) as Country[]).sort((a, b) =>
    t(countries[a]).localeCompare(t(countries[b]), locale())), [t]);
  const groups = useMemo(() => {
    const terms = normalize(query.trim()).split(/\s+/);
    return order.filter(c => !country || country === c).map(c => {
      const name = t(countries[c]);
      const matches = roads.filter(r => {
        if (r.country !== c) return false;
        const text = normalize([r.name, r.region, t(r.region), name, countries[c], t(r.type)].join(' '));
        return terms.every(q => text.includes(q));
      });
      return { c, name, matches };
    }).filter(g => g.matches.length);
  }, [country, order, query, t]);
  return <>
    <div className="road-search">
      <label><Search /><input type="search" aria-label={t('Search roads')} placeholder={t('Search roads')} value={query}
        onChange={e => search(e.target.value)} /></label>
      <select aria-label={t('Country')} value={country} onChange={e => filter(e.target.value)}>
        <option value="">{t('All countries')}</option>
        {order.map(c => <option key={c} value={c}>{t(countries[c])}</option>)}
      </select>
    </div>
    <div className="course-list famous-list" aria-busy={loading} key={country + query}>
      {groups.map(({ c, name, matches }) => <section key={c} aria-label={name}>
        <h3><span aria-hidden="true">{flag(c)}</span>{name}<small>{matches.length}</small></h3>
        {matches.map(r => <button key={r.id} className="road-card" disabled={loading} aria-pressed={active === r.id}
          onClick={async () => { if (await useRideStore.getState().loadRoad(r.id)) close?.(); }}
          title={t('Reference course') + ' · ' + decimal(r.referenceKm) + ' km · ' + r.referenceGain.toLocaleString(locale()) + ' m'}>
          <span className="road-info"><strong>{r.name}</strong><small>{t(r.region)}, {name} · {t(r.type)}</small>
            <span className="option-meta"><Route />{decimal(r.distance / 1000)} km <Mountain />{r.gain.toLocaleString(locale())} m</span>
          </span>
          <svg viewBox="0 0 41 24" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={'0,24 ' + r.profile + ' 41,24'} fill="currentColor" opacity=".16" />
            <polyline points={r.profile} fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          </svg>
          {active === r.id && <Check />}
        </button>)}
      </section>)}
      {!groups.length && <div className="blank"><p>{t('No matching roads.')}</p>
        <button className="minor" onClick={() => { search(''); filter(''); }}>{t('Clear filters')}</button>
      </div>}
      {error && <p className="warning">{t(error)}</p>}
    </div>
    <small className="road-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
      {t('Maps and road data © OpenStreetMap contributors')}</a> · <a href="https://brouter.de/" target="_blank" rel="noreferrer">BRouter</a></small>
  </>;
}
