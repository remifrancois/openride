/**
 * Throttle-proof interval ticker.
 *
 * Browsers throttle main-thread timers in background tabs (to ≥1 s, sometimes
 * ≥60 s), which would freeze the ride loop and drop SIM updates to the trainer.
 * Dedicated Web Workers are exempt from this throttling, so the ticker runs a
 * tiny inline worker (via a Blob URL — CSP `worker-src blob:` is allowed) that
 * posts a message every `intervalMs`.
 *
 * Falls back to plain setInterval where Workers/Blob URLs are unavailable
 * (tests / very old browsers).
 */

export interface Ticker {
  stop(): void;
}

const WORKER_SOURCE = `
  let timer = null;
  onmessage = (e) => {
    if (e.data && e.data.type === 'start') {
      if (timer) clearInterval(timer);
      timer = setInterval(() => postMessage('tick'), e.data.intervalMs);
    } else if (e.data && e.data.type === 'stop') {
      if (timer) clearInterval(timer);
      timer = null;
    }
  };
`;

function canUseWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  );
}

/** Start a ticker that calls `onTick` every `intervalMs`, immune to tab throttling. */
export function startTicker(intervalMs: number, onTick: () => void): Ticker {
  if (canUseWorker()) {
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'application/javascript' }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url); // the worker keeps its own reference
      worker.onmessage = () => onTick();
      worker.postMessage({ type: 'start', intervalMs });
      return {
        stop() {
          worker.postMessage({ type: 'stop' });
          worker.terminate();
        },
      };
    } catch {
      /* fall through to setInterval */
    }
  }
  const handle = setInterval(onTick, intervalMs);
  return {
    stop() {
      clearInterval(handle);
    },
  };
}
