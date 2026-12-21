import { describe, it, expect, beforeEach } from 'vitest';
import {
  readJSON,
  writeJSON,
  writeJSONChecked,
  readString,
  writeString,
  removeItem,
  listKeys,
  hasStorage,
} from './storage';

describe('storage helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('detects storage availability in jsdom', () => {
    expect(hasStorage()).toBe(true);
  });

  it('round-trips JSON values', () => {
    writeJSON('k', { a: 1, b: 'two' });
    expect(readJSON('k', null)).toEqual({ a: 1, b: 'two' });
  });

  it('returns the fallback for missing keys', () => {
    expect(readJSON('missing', 'fb')).toBe('fb');
  });

  it('returns the fallback for corrupt JSON instead of throwing', () => {
    window.localStorage.setItem('bad', '{not json');
    expect(readJSON('bad', 42)).toBe(42);
  });

  it('writeJSONChecked reports success', () => {
    expect(writeJSONChecked('k', [1, 2, 3])).toBe(true);
    expect(readJSON('k', [])).toEqual([1, 2, 3]);
  });

  it('reads/writes raw strings and removes on null', () => {
    writeString('s', 'hello');
    expect(readString('s')).toBe('hello');
    writeString('s', null);
    expect(readString('s')).toBeNull();
  });

  it('removeItem deletes a key', () => {
    writeJSON('gone', 1);
    removeItem('gone');
    expect(readJSON('gone', null)).toBeNull();
  });

  it('listKeys returns only keys with the prefix', () => {
    writeJSON('ns:a', 1);
    writeJSON('ns:b', 2);
    writeJSON('other', 3);
    expect(listKeys('ns:').sort()).toEqual(['ns:a', 'ns:b']);
  });
});
