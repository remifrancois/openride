/** One queue per remote service. Repeated clicks share an in-flight call. */
export function jsonService(intervalMs = 1100, timeoutMs = 12_000) {
  let slot = 0;
  const responses = new Map<string, Promise<unknown>>();
  return (url: string, signal?: AbortSignal): Promise<unknown> => {
    const cached = responses.get(url);
    if (cached && !signal) return cached;
    const wait = Math.max(0, slot - Date.now());
    slot = Date.now() + wait + intervalMs;

    const run = async () => {
      if (wait) await new Promise(resolve => setTimeout(resolve, wait));
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(cancel, timeoutMs);
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
          credentials: 'omit',
        });
        if (!response.ok) throw new Error('Service returned HTTP ' + response.status);
        return (await response.json()) as unknown;
      } catch (error) {
        if (controller.signal.aborted && !signal?.aborted) throw new Error('Service timed out. Try again later.');
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
      }
    };
    const pending = run();
    if (!signal) {
      if (responses.size >= 32) responses.delete(responses.keys().next().value!);
      responses.set(url, pending);
      void pending.catch(() => responses.delete(url));
    }
    return pending;
  };
}
