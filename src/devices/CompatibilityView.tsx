/**
 * CompatibilityView (/compatibility) — the "will my gear work?" reference.
 *
 * Renders the full market compatibility matrix (filterable by brand, category
 * and text), a protocol legend, sensor support, and the browser/platform matrix.
 */

import { useTranslation } from '@/app/preferences';
import { useMemo, useState } from 'react';
import {
  DEVICES,
  DEVICE_CATEGORIES,
  BROWSER_SUPPORT,
  PROTOCOLS,
  brandsInCatalog,
  type Support,
  type DeviceCategory,
  type DeviceEntry,
} from './catalog';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { pluginRegistry } from '@/trainer/plugins';

const SUPPORT_STYLE: Record<Support, { label: string; cls: string }> = {
  full: { label: '✓', cls: 'text-live' },
  partial: { label: '~', cls: 'text-amber' },
  none: { label: '—', cls: 'text-white/25' },
  bridge: { label: '🔌', cls: 'text-accent' },
};

function Cell({ s }: { s: Support }) {
  const t = useTranslation();
  const v = SUPPORT_STYLE[s];
  return <span className={`font-mono font-bold ${v.cls}`} title={t(s)} aria-label={t(s)} role="img">{v.label}</span>;
}

function DeviceRow({ d }: { d: DeviceEntry }) {
  const t = useTranslation();
  return (
    <tr className="border-t border-white/5 hover:bg-white/5">
      <td className="px-3 py-2">
        <div className="font-medium text-white">{d.model}</div>
        <div className="font-mono text-[11px] text-white/45">{d.brand}</div>
        {d.notes && <div className="mt-0.5 text-[11px] text-white/40">{t(d.notes)}</div>}
      </td>
      <td className="px-2 py-2 text-center"><Cell s={d.bleFtms} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.antFec} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.power} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.cadence} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.sim} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.erg} /></td>
      <td className="px-2 py-2 text-center"><Cell s={d.resistance ?? d.erg} /></td>
      <td className="px-2 py-2 text-center font-mono text-xs text-white/70">
        {d.maxGrade != null ? `${d.maxGrade}%` : '—'}
      </td>
      <td className="px-2 py-2 text-center font-mono text-xs text-white/70">
        {d.maxWatts != null ? `${d.maxWatts}` : '—'}
      </td>
      <td className="px-2 py-2 text-center font-mono text-xs text-white/70">
        {d.accuracyPct != null ? `±${d.accuracyPct}%` : '—'}
      </td>
    </tr>
  );
}

export function CompatibilityView() {
  const t = useTranslation();
  const [query, setQuery] = useState('');
  const [brand, setBrand] = useState<string>('all');
  const [category, setCategory] = useState<DeviceCategory | 'all'>('all');

  const brands = useMemo(() => brandsInCatalog(), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEVICES.filter((d) => {
      if (brand !== 'all' && d.brand !== brand) return false;
      if (category !== 'all' && d.category !== category) return false;
      if (q && !`${d.brand} ${d.model} ${t(d.notes ?? '')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [query, brand, category, t]);

  const grouped = useMemo(() => {
    const map = new Map<DeviceCategory, DeviceEntry[]>();
    for (const d of filtered) {
      const arr = map.get(d.category) ?? [];
      arr.push(d);
      map.set(d.category, arr);
    }
    return map;
  }, [filtered]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <Link className="inline-controls muted mb-3" to="/devices"><ArrowLeft /> {t('My devices')}</Link>
        <h1 className="page-title">{t('Device compatibility')}</h1>
        <p className="mt-2 max-w-3xl text-white/60">
          {t('This guide covers {models} models from {brands} brands.', { models: DEVICES.length, brands: brands.length })} {t('Firmware and browser support vary. Check the features of your paired trainer in My devices.')}
        </p>

        {/* Protocol legend */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROTOCOLS.map((p) => (
            <div key={p.id} className="rounded-sm border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-baseline justify-between">
                <span className="font-display text-sm font-semibold text-white">{t(p.name)}</span>
                {p.uuid && <span className="font-mono text-[11px] text-accent">{p.uuid}</span>}
              </div>
              <p className="mt-1 text-xs text-white/55">{t(p.purpose)}</p>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search brand or model…')}
            aria-label={t('Search devices by brand or model')}
            className="min-w-52 flex-1 rounded-sm border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white outline-none focus:border-accent"
          />
          <select
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            aria-label={t('Filter by brand')}
            className="rounded-sm border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white outline-none"
          >
            <option value="all">{t('All brands')}</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as DeviceCategory | 'all')}
            aria-label={t('Filter by category')}
            className="rounded-sm border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white outline-none"
          >
            <option value="all">{t('All categories')}</option>
            {DEVICE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.label)}
              </option>
            ))}
          </select>
        </div>

        {/* Legend row */}
        <div className="mt-3 flex flex-wrap gap-4 font-mono text-[11px] text-white/50">
          <span><span className="text-live font-bold">✓</span> {t('full')}</span>
          <span><span className="text-amber font-bold">~</span> {t('partial')}</span>
          <span><span className="text-white/25 font-bold">—</span> {t('none')}</span>
          <span><span className="text-accent font-bold">🔌</span> {t('needs bridge')}</span>
        </div>

        {/* Matrix, grouped by category */}
        <div className="mt-4 space-y-8">
          {DEVICE_CATEGORIES.filter((c) => grouped.has(c.id)).map((c) => (
            <section key={c.id}>
              <h2 className="mb-2 font-display text-lg font-semibold text-white">{t(c.label)}</h2>
              <div className="overflow-x-auto rounded-sm border border-white/10">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-white/[0.04] text-left font-mono text-[11px] uppercase tracking-wider text-white/55">
                      <th className="px-3 py-2">{t('Device')}</th>
                      <th className="px-2 py-2 text-center">BLE FTMS</th>
                      <th className="px-2 py-2 text-center">ANT+ FE-C</th>
                      <th className="px-2 py-2 text-center">{t('Power')}</th>
                      <th className="px-2 py-2 text-center">{t('Cadence')}</th>
                      <th className="px-2 py-2 text-center">{t('Sim')}</th>
                      <th className="px-2 py-2 text-center">ERG</th>
                      <th className="px-2 py-2 text-center">{t('Strength')}</th>
                      <th className="px-2 py-2 text-center">{t('Max grade')}</th>
                      <th className="px-2 py-2 text-center">{t('Peak W')}</th>
                      <th className="px-2 py-2 text-center">{t('Accuracy')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grouped.get(c.id)!.map((d) => (
                      <DeviceRow key={d.id} d={d} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          {filtered.length === 0 && (
            <p className="text-white/50">{t('No devices match your filters.')}</p>
          )}
        </div>

        {/* Connection methods (plugins) */}
        <section className="mt-10">
          <h2 className="mb-2 font-display text-lg font-semibold text-white">
            {t('Connection methods (plugins)')}
          </h2>
          <p className="mb-3 max-w-3xl text-sm text-white/50">
            {t('These built-in plugins report availability in your current browser.')}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {pluginRegistry.all().map((p) => {
              const available = p.isAvailable();
              return (
                <div key={p.id} className="rounded-sm border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-white">{t(p.name)}</span>
                    <span
                      className={`rounded-sm px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                        available ? 'bg-live/20 text-live' : 'bg-white/10 text-white/45'
                      }`}
                    >
                      {available ? t('available') : t('unavailable')}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-accent">
                    {p.protocol} · {t(p.kind)}
                  </div>
                  <p className="mt-1 text-xs text-white/55">{t(p.description)}</p>
                  {!available && p.unavailableReason() && (
                    <p className="mt-1 font-mono text-[11px] text-amber">{t(p.unavailableReason() ?? '')}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Browser support */}
        <section className="mt-10">
          <h2 className="mb-2 font-display text-lg font-semibold text-white">
            {t('Browser & platform support')}
          </h2>
          <div className="overflow-x-auto rounded-sm border border-white/10">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-white/[0.04] text-left font-mono text-[11px] uppercase tracking-wider text-white/55">
                  <th className="px-3 py-2">{t('Platform')}</th>
                  <th className="px-2 py-2 text-center">Web Bluetooth</th>
                  <th className="px-2 py-2 text-center">ANT+ (WebUSB)</th>
                  <th className="px-3 py-2">{t('Note')}</th>
                </tr>
              </thead>
              <tbody>
                {BROWSER_SUPPORT.map((r) => (
                  <tr key={r.platform} className="border-t border-white/5">
                    <td className="px-3 py-2 text-white">{t(r.platform)}</td>
                    <td className="px-2 py-2 text-center">
                      <Cell s={r.webBluetooth} />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <Cell s={r.antBridge} />
                    </td>
                    <td className="px-3 py-2 text-white/55">{t(r.note ?? '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 max-w-3xl text-sm text-white/50">
            {t('For Bluetooth FTMS, try a browser with Web Bluetooth. For ANT+ FE-C, use a compatible USB stick and WebUSB.')}
          </p>
        </section>
      </div>
    </div>
  );
}
