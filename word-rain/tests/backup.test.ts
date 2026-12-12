import { describe, expect, it } from 'vitest';
import { applyBackup, BACKUP_VERSION, backupFileName, clearWordRainData, makeBackup, parseBackup, type KeyStore } from '../app/utils/backup';

function store(init: Record<string, string> = {}): KeyStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const DEVICE = {
  'wordrain:student': '{"v":2,"name":"Lan","classes":[]}',
  'wordrain:streak': '{"last":"2026-12-11","count":3,"best":5}',
  'wordrain:srs:set-1': '{}',
  'wordrain:theme': 'noel',
  'wordrain:offline:list': '[]',
  'wordrain:dict': '{}',
  'CognitoIdentityServiceProvider.abc.idToken': 'secret',
  'other-site': 'x',
};

describe('backup file', () => {
  it('holds every Word Rain entry, not caches, not the teacher session, not other data', () => {
    const b = makeBackup(store(DEVICE), new Date('2026-12-12T00:00:00Z'));
    expect(Object.keys(b.data)).toEqual(['wordrain:srs:set-1', 'wordrain:streak', 'wordrain:student', 'wordrain:theme']);
    expect(b).toMatchObject({ format: 'word-rain-backup', version: BACKUP_VERSION, exportedAt: '2026-12-12T00:00:00.000Z' });
    expect(JSON.stringify(b)).not.toContain('secret');
  });

  it('restores on another device, replacing its Word Rain data but keeping caches and other keys', () => {
    const b = makeBackup(store(DEVICE));
    const other = store({ 'wordrain:student': '{"name":"old"}', 'wordrain:best:x': '{"fast":1}', 'wordrain:dict': '{"a":1}', keep: '1' });
    const parsed = parseBackup(JSON.stringify(b));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) applyBackup(other, parsed.backup);
    expect(other.data.get('wordrain:student')).toBe(DEVICE['wordrain:student']);
    expect(other.data.has('wordrain:best:x')).toBe(false); // replaced, not merged
    expect(other.data.get('wordrain:dict')).toBe('{"a":1}');
    expect(other.data.get('keep')).toBe('1');
  });

  it('refuses anything that is not a valid backup, before writing', () => {
    expect(parseBackup('not json')).toMatchObject({ ok: false });
    expect(parseBackup('{"format":"other"}')).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ format: 'word-rain-backup', version: 99, data: {} }))).toMatchObject({ ok: false, error: expect.stringMatching(/mới hơn/) });
    expect(parseBackup(JSON.stringify({ format: 'word-rain-backup', version: 1, data: { 'evil-key': 'x' } }))).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ format: 'word-rain-backup', version: 1, data: { 'wordrain:x': 5 } }))).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ format: 'word-rain-backup', version: 1, data: { 'wordrain:dict': '{}' } }))).toMatchObject({ ok: false });
  });

  it('reads a file saved with a BOM', () => {
    expect(parseBackup('﻿' + JSON.stringify(makeBackup(store(DEVICE)))).ok).toBe(true);
  });

  it('clearing removes only Word Rain entries', () => {
    const s = store(DEVICE);
    clearWordRainData(s);
    expect([...s.data.keys()].sort()).toEqual(['CognitoIdentityServiceProvider.abc.idToken', 'other-site']);
  });

  it('names the file with the date', () => {
    expect(backupFileName(new Date(2026, 0, 5))).toBe('word-rain-sao-luu-2026-01-05.json');
  });
});
