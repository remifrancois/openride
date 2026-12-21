import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { idbDelete, idbGet, idbPut } from './idb';
import { getRepository } from '@/models/repository';

describe('browser activity storage', () => {
  it('commits writes and lazily migrates a legacy blob', async () => {
    const key = 'openride-core:test:activity:one';
    const legacy = { title: 'Ridden yesterday' };
    localStorage.setItem(key, JSON.stringify(legacy));
    expect(await getRepository('test').getActivity('one')).toEqual(legacy);
    expect(localStorage.getItem(key)).toBeNull();
    expect(await idbGet(key)).toEqual(legacy);
    await idbDelete(key);
    expect(await idbGet(key)).toBeUndefined();
  });

  it('does not resolve a write rolled back after request success', async () => {
    const put = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, ...args) {
      const req = put.apply(this, args);
      req.addEventListener('success', () => this.transaction.abort());
      return req;
    });
    try {
      await expect(idbPut('abort', 'value')).rejects.toThrow();
      expect(await idbGet('abort')).toBeUndefined();
    } finally { spy.mockRestore(); }
  });
});
