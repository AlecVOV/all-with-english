/**
 * After a word-chain game: every entry with its part of speech and meaning,
 * to read on screen and to save as a .txt file, one line per entry:
 *
 *   apple - noun - quả táo
 *   email - noun - a message sent electronically
 *   give up - phrasal verb - to stop trying
 *
 * A lesson word keeps the lesson's (Vietnamese) meaning; any other word gets
 * the English definition from the dictionaries (dictionaryapi.dev, Wiktionary,
 * Datamuse; none has Vietnamese).
 */
export interface ChainReviewEntry {
  word: string;
  /** part of speech, null when unknown */
  pos: string | null;
  /** meaning, null when it could not be found */
  meaning: string | null;
}

const MISSING = '-';
/** one line per entry: no line breaks inside a field, no " - " confusion from stray spaces */
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export function chainToText(entries: readonly ChainReviewEntry[]): string {
  return entries.map((e) => [clean(e.word), clean(e.pos) || MISSING, clean(e.meaning) || MISSING].join(' - ')).join('\n') + (entries.length ? '\n' : '');
}

/** noi-tu-YYYY-MM-DD.txt, in the device's own date */
export function chainFileName(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `noi-tu-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.txt`;
}

/** Save the text as a UTF-8 file on this device (no upload anywhere). */
export function downloadText(text: string, fileName: string) {
  // the BOM makes old Windows Notepad read the Vietnamese correctly
  const blob = new Blob(['﻿', text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
