import { useTranslation } from '@/app/preferences';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const t = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current!;
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    return () => { el.close?.(); };
  }, []);
  return (
    <dialog className="sheet" ref={ref} aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); close(); }}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <div className="sheet-head"><h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label={t('Close')}><X /></button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}

export function Range({ label, unit, value, min, max, step = 1, change }: {
  label: string; unit: string; value: number; min: number; max: number; step?: number; change: (n: number) => void;
}) {
  return <label className="range">
    <span>{label} <strong>{value} {unit}</strong></span>
    <input type="range" min={min} max={max} step={step} value={value}
      aria-label={label} onChange={e => change(e.currentTarget.valueAsNumber)} />
  </label>;
}
