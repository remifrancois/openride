/**
 * DebugConsole — an in-app diagnostics overlay for self-hosting riders.
 *
 * Shows the live verbose log (BLE frames, telemetry, SIM, arbiter, engine,
 * plugin events) with category/level filters, autoscroll, clear/copy/export,
 * and a small command "shell" for on-demand diagnostics.
 */

import { useTranslation } from '@/app/preferences';
import { useEffect, useMemo, useRef, useState } from 'react';
import { debug, type DebugEvent, type DebugCategory, type DebugLevel } from './logger';
import { runDebugCommand } from './commands';

const CATEGORIES: DebugCategory[] = [
  'system',
  'ble',
  'telemetry',
  'sim',
  'arbiter',
  'engine',
  'plugin',
  'geo',
  'store',
];

const LEVEL_COLOR: Record<DebugLevel, string> = {
  debug: 'text-white/50',
  info: 'text-white/80',
  warn: 'text-amber',
  error: 'text-warn',
};

function dirColor(e: DebugEvent): string {
  if (e.dir === 'tx') return 'text-live';
  if (e.dir === 'rx') return 'text-accent';
  return LEVEL_COLOR[e.level];
}

function ts(t: number): string {
  return new Date(t).toISOString().substr(11, 12);
}

export function DebugConsole({ onClose }: { onClose: () => void }) {
  const t = useTranslation();
  const [events, setEvents] = useState<DebugEvent[]>(debug.snapshot());
  const [active, setActive] = useState<Set<DebugCategory>>(new Set(CATEGORIES));
  const [minLevel, setMinLevel] = useState<DebugLevel>('debug');
  const [autoscroll, setAutoscroll] = useState(true);
  const [cmd, setCmd] = useState('');
  const [cmdOut, setCmdOut] = useState<string[]>(['Type `help` for commands.']);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => debug.subscribe((evts) => setEvents([...evts])), []);

  useEffect(() => {
    if (autoscroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [events, autoscroll]);

  const filtered = useMemo(() => {
    const order = { debug: 0, info: 1, warn: 2, error: 3 };
    return events.filter((e) => active.has(e.category) && order[e.level] >= order[minLevel]);
  }, [events, active, minLevel]);

  function toggleCat(c: DebugCategory) {
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  }

  async function copyLog() {
    try {
      await navigator.clipboard.writeText(debug.export());
      setCmdOut((o) => [...o, '> copied log to clipboard']);
    } catch {
      setCmdOut((o) => [...o, '! clipboard unavailable']);
    }
  }

  function exportLog() {
    const blob = new Blob([debug.export()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openride-debug-${Date.now()}.log`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function submitCmd(e: React.FormEvent) {
    e.preventDefault();
    if (!cmd.trim()) return;
    const out = runDebugCommand(cmd.trim());
    setCmdOut((o) => [...o, `$ ${cmd}`, ...out]);
    setCmd('');
  }

  return (
    <div className="diagnostics pointer-events-auto fixed bottom-0 left-0 right-0 z-40 flex h-[45vh] flex-col border-t-2 border-accent/50 bg-[#0a1519]/95 backdrop-blur">
      {/* header / filters */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
        <span className="font-mono text-xs font-bold uppercase tracking-widest text-accent">
          {t('Debug console')}
        </span>
        <span className="font-mono text-[10px] text-white/40">{filtered.length} {t('events')}</span>
        <div className="mx-2 h-4 w-px bg-white/15" />
        {CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => toggleCat(c)}
            className={`rounded-sm px-1.5 py-0.5 font-mono text-[10px] uppercase ${
              active.has(c) ? 'bg-accent/25 text-white' : 'text-white/35 hover:text-white/60'
            }`}
          >
            {t(c)}
          </button>
        ))}
        <div className="mx-2 h-4 w-px bg-white/15" />
        <select
          value={minLevel}
          onChange={(e) => {
            const lvl = e.target.value as DebugLevel;
            setMinLevel(lvl);
            debug.setMinLevel(lvl);
          }}
          aria-label={t('Minimum log level')}
          className="rounded-sm border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-white"
        >
          <option value="debug">{t('debug+')}</option>
          <option value="info">{t('info+')}</option>
          <option value="warn">{t('warn+')}</option>
          <option value="error">{t('error')}</option>
        </select>
        <label className="flex items-center gap-1 font-mono text-[10px] text-white/60">
          <input type="checkbox" checked={autoscroll} onChange={(e) => setAutoscroll(e.target.checked)} />
          {t('autoscroll')}
        </label>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={copyLog} className="rounded-sm border border-white/15 px-2 py-0.5 font-mono text-[10px] text-white/70 hover:bg-white/10">
            {t('copy')}
          </button>
          <button onClick={exportLog} className="rounded-sm border border-white/15 px-2 py-0.5 font-mono text-[10px] text-white/70 hover:bg-white/10">
            {t('export')}
          </button>
          <button onClick={() => debug.clear()} className="rounded-sm border border-white/15 px-2 py-0.5 font-mono text-[10px] text-white/70 hover:bg-white/10">
            {t('clear')}
          </button>
          <button onClick={onClose} className="rounded-sm border border-white/15 px-2 py-0.5 font-mono text-[10px] text-white/70 hover:bg-white/10">
            {t('close')}
          </button>
        </div>
      </div>

      {/* log */}
      <div ref={logRef} className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed">
        {filtered.length === 0 ? (
          <div className="text-white/40">{t('No events. Interact with the app (connect a device, start a ride)…')}</div>
        ) : (
          filtered.map((e) => (
            <div key={e.id} className="whitespace-pre-wrap break-all">
              <span className="text-white/30">{ts(e.t)} </span>
              <span className="text-white/45">
                {t(e.category)}
                {e.dir ? `/${e.dir}` : ''}:
              </span>{' '}
              <span className={dirColor(e)}>{e.message}</span>
              {e.data !== undefined && (
                <span className="text-white/40"> {safeStringify(e.data)}</span>
              )}
            </div>
          ))
        )}
      </div>

      {/* command shell */}
      <div className="border-t border-white/10 bg-black/30">
        {cmdOut.length > 0 && (
          <div className="max-h-24 overflow-y-auto px-3 py-1 font-mono text-[11px] text-white/60">
            {cmdOut.slice(-40).map((l, i) => (
              <div key={i} className="whitespace-pre-wrap">{t(l)}</div>
            ))}
          </div>
        )}
        <form onSubmit={submitCmd} className="flex items-center gap-2 px-3 py-1.5">
          <span className="font-mono text-xs text-accent">$</span>
          <input
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            placeholder="help, state, devices, plugins, caps, level <n>, selftest, clear"
            aria-label={t('Debug command')}
            className="flex-1 bg-transparent font-mono text-xs text-white outline-none placeholder:text-white/30"
          />
        </form>
      </div>
    </div>
  );
}

function safeStringify(v: unknown): string {
  try {
    return typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    return String(v);
  }
}
