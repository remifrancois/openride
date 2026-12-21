/** PlaceSearch — Nominatim geocoding input with a result picker. */

import { useTranslation } from '@/app/preferences';
import { useState } from 'react';
import { geocode, type GeocodeResult } from '@/routing/geocode';

export function PlaceSearch({
  label,
  placeholder,
  value,
  onPick,
  onClear,
}: {
  label: string;
  placeholder: string;
  value: GeocodeResult | null;
  onPick: (r: GeocodeResult) => void;
  onClear: () => void;
}) {
  const t = useTranslation();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    if (!q.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const matches = await geocode(q);
      setResults(matches);
      if (!matches.length) setErr('No matching places. Try a town or coordinates.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Search failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="font-mono text-[10px] uppercase tracking-widest text-white/45">{label}</div>
      {value ? (
        <div className="mt-1 flex items-center justify-between rounded-sm border border-accent/40 bg-accent/10 px-2 py-1.5">
          <span className="truncate text-sm text-white">{value.shortName}</span>
          <button
            onClick={() => {
              setResults([]);
              onClear();
            }}
            className="ml-2 font-mono text-[11px] text-white/50"
          >
            {t('change')}
          </button>
        </div>
      ) : (
        <>
          <div className="mt-1 flex gap-2">
            <input
              aria-label={label}
              disabled={busy}
              value={q}
              onChange={(e) => { setQ(e.target.value); setResults([]); setErr(null); }}
              onKeyDown={(e) => e.key === 'Enter' && run()}
              placeholder={placeholder}
              className="min-w-0 flex-1 rounded-sm border border-white/15 bg-black/40 px-2 py-1.5 font-mono text-sm text-white outline-none focus:border-accent"
            />
            <button
              onClick={run}
              disabled={busy || !q.trim()}
              className="rounded-sm border border-white/15 px-3 py-1.5 font-mono text-xs text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              {busy ? '…' : t('Search')}
            </button>
          </div>
          {err && <p className="mt-1 font-mono text-[11px] text-warn">{t(err)}</p>}
          {results.length > 0 && (
            <ul className="mt-1 max-h-40 overflow-y-auto rounded-sm border border-white/10 bg-black/40">
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    onClick={() => {
                      onPick(r);
                      setResults([]);
                    }}
                    className="block w-full truncate px-2 py-1.5 text-left text-xs text-white/75 hover:bg-white/10"
                  >
                    {r.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
