/**
 * One word per line, the same format everywhere (round 11): the lesson
 * form's quick entry, the lesson's .txt download and import, and the word
 * chain's .txt file.
 *
 *   sightseeing - noun - the activity of visiting interesting places as a tourist
 *   beauty - noun - vẻ đẹp
 *   give up - phrasal verb - từ bỏ
 *   kick - - - đá            (no part of speech: "-" in its place)
 *
 * Separators: " - ", " – ", " — ", " | " (spaces on both sides, so
 * "well-known" stays one word) or a Tab (pasted from Excel). The line is cut
 * at the first two separators, so a meaning may contain " - ".
 *
 * Older lines have two parts, "term - meaning", sometimes with the part of
 * speech at the start of the meaning ("apple - (n) quả táo", "run - v. chạy"):
 * it is taken out. A middle part that is not a part of speech
 * ("well - known - nổi tiếng") means the line has two parts: term "well",
 * meaning "known - nổi tiếng" (write "well-known" without spaces).
 */

export const POS_LIST = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'phrasal verb',
  'phrase',
  'idiom',
  'preposition',
  'conjunction',
  'pronoun',
  'determiner',
  'interjection',
] as const;
export type Pos = (typeof POS_LIST)[number];

/** longest part of speech the server accepts (amplify/data/lessons: MAX_POS) */
export const POS_MAX = 30;

const ALIASES: Record<string, Pos> = {};
const alias = (pos: Pos, ...names: string[]) => {
  for (const n of [pos, ...names]) ALIASES[n] = pos;
};
alias('noun', 'n', 'nn', 'danh từ', 'dt', 'n phrase', 'noun phrase');
alias('verb', 'v', 'vb', 'động từ', 'đt');
alias('adjective', 'adj', 'tính từ', 'tt');
alias('adverb', 'adv', 'trạng từ', 'phó từ');
alias('phrasal verb', 'phr v', 'phrv', 'phr verb', 'phrasal', 'cụm động từ', 'cđt', 'v phr');
alias('phrase', 'phr', 'cụm từ', 'exp', 'expression');
alias('idiom', 'idm', 'thành ngữ');
alias('preposition', 'prep', 'giới từ');
alias('conjunction', 'conj', 'liên từ');
alias('pronoun', 'pron', 'đại từ');
alias('determiner', 'det', 'từ hạn định');
alias('interjection', 'interj', 'int', 'excl', 'thán từ');

/**
 * The standard name of a part of speech ("n", "(n)", "N.", "danh từ" → "noun"),
 * or null if it is not one. A bare "a" is too common a word to mean
 * "adjective": only "(a)" and "a." count.
 */
export function normalizePos(s: string | null | undefined): Pos | null {
  if (!s) return null;
  const raw = s.normalize('NFC').trim();
  const key = raw
    .toLowerCase()
    .replace(/[()[\].]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!key) return null;
  if (key === 'a') return /[(.]/.test(raw) ? 'adjective' : null;
  return ALIASES[key] ?? null;
}

const SHORT: Record<Pos, string> = {
  noun: '(n)',
  verb: '(v)',
  adjective: '(adj)',
  adverb: '(adv)',
  'phrasal verb': '(phr v)',
  phrase: '(phr)',
  idiom: '(idiom)',
  preposition: '(prep)',
  conjunction: '(conj)',
  pronoun: '(pron)',
  determiner: '(det)',
  interjection: '(interj)',
};

/** "(n)", "(adj)", "(phr v)"… for a short tag; a part of speech it does not know is shown as written, in brackets. */
export function posShort(pos: string | null | undefined): string {
  if (!pos?.trim()) return '';
  const p = normalizePos(pos);
  return p ? SHORT[p] : `(${pos.trim()})`;
}

export interface WordLine {
  term: string;
  /** a standard part of speech, or what was written when it is not one we know; null when there is none */
  pos: string | null;
  meaning: string;
}

const SEPARATOR = /\s+[-–—|]\s+|\s*\t\s*/;
/** a lone "-" stands for "nothing here" (the .txt files write missing fields that way) */
const isPlaceholder = (s: string) => /^[-–—]$/.test(s.trim());

/** "(n) quả táo", "n. quả táo", "adj: đẹp" → the part of speech and the rest. */
function leadingPos(meaning: string): { pos: Pos; rest: string } | null {
  const m = meaning.match(/^\(([^()]{1,24})\)\s*(.*)$/s) ?? meaning.match(/^([A-Za-zÀ-ỹ]{1,6}(?:\.?\s?[A-Za-z]{1,4})?)[.:]\s+(.*)$/s);
  if (!m) return null;
  const pos = normalizePos(m[0].startsWith('(') ? `(${m[1]})` : `${m[1]}.`);
  return pos ? { pos, rest: m[2]!.replace(/^[:\s]+/, '').trim() } : null;
}

/** One line → term, part of speech, meaning; null for an empty line. */
export function parseWordLine(line: string): WordLine | null {
  const text = line.normalize('NFC').replace(/\r$/, '').trim();
  if (!text) return null;
  const first = text.match(SEPARATOR);
  if (!first || first.index === undefined) return { term: text, pos: null, meaning: '' };
  const term = text.slice(0, first.index).trim();
  const rest = text.slice(first.index + first[0].length);

  const second = rest.match(SEPARATOR);
  if (second && second.index !== undefined) {
    const mid = rest.slice(0, second.index).trim();
    const after = rest.slice(second.index + second[0].length).trim();
    const meaning = isPlaceholder(after) ? '' : after;
    if (isPlaceholder(mid) || !mid) return { term, pos: null, meaning };
    const pos = normalizePos(mid);
    if (pos) return { term, pos, meaning };
    // a Tab-separated row (Excel) is always term / part of speech / meaning
    if (first[0].includes('\t') && second[0].includes('\t') && mid.length <= POS_MAX) return { term, pos: mid, meaning };
  }
  // "kick - - đá": an empty part of speech written as "- " at the start
  const empty = rest.match(/^[-–—]\s+(.*)$/s);
  if (empty) return { term, pos: null, meaning: empty[1]!.trim() };
  // two parts; the part of speech may open the meaning
  const meaning = rest.trim();
  const lead = leadingPos(meaning);
  if (lead) return { term, pos: lead.pos, meaning: lead.rest };
  return { term, pos: null, meaning: isPlaceholder(meaning) ? '' : meaning };
}

/** Every non-empty line of a text (a pasted list, a .txt or .csv file). */
export function parseWordLines(text: string): WordLine[] {
  return text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map(parseWordLine)
    .filter((w): w is WordLine => !!w);
}

/** one line: no line breaks inside a field, single spaces */
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "term - pos - meaning", "-" for a missing part (as the word chain's file always wrote it). */
export function formatWordLine(w: { term: string; pos?: string | null; meaning?: string | null }): string {
  return [clean(w.term), clean(w.pos) || '-', clean(w.meaning) || '-'].join(' - ');
}

/** Many lines, ending with a line break (an empty list is an empty text). */
export function formatWordLines(words: ReadonlyArray<{ term: string; pos?: string | null; meaning?: string | null }>): string {
  return words.map(formatWordLine).join('\n') + (words.length ? '\n' : '');
}

/** A meaning that still starts with "(n)" or "adj." (lessons typed before round 11): the part of speech it holds. */
export function splitPosFromMeaning(meaning: string): { pos: Pos; meaning: string } | null {
  const lead = leadingPos(meaning.trim());
  return lead && lead.rest ? { pos: lead.pos, meaning: lead.rest } : null;
}

/** One CSV row → its fields (commas or semicolons; double quotes may wrap a field, "" is a quote). */
function csvFields(row: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < row.length; i += 1) {
    const c = row[i]!;
    if (quoted) {
      if (c === '"' && row[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"' && !cur.trim()) quoted = true;
    else if (c === sep) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/**
 * A .csv saved from Excel or Google Sheets: term, part of speech, meaning
 * (or term, meaning). The separator is whichever of ; and , the first row
 * has more of. A header row ("term", "từ"…) is skipped.
 */
export function parseCsvWords(text: string): WordLine[] {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter((r) => r.trim());
  if (!rows.length) return [];
  const first = rows[0]!;
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: WordLine[] = [];
  rows.forEach((row, i) => {
    const f = csvFields(row, sep).map((x) => x.normalize('NFC'));
    if (i === 0 && /^(term|word|từ|tu|từ vựng|vocabulary)$/i.test(f[0] ?? '')) return;
    if (!f[0]) return;
    if (f.length >= 3) {
      const pos = normalizePos(f[1]) ?? (f[1] ? f[1] : null);
      out.push({ term: f[0], pos: pos && pos !== '-' ? pos : null, meaning: f.slice(2).join(sep === ',' ? ', ' : '; ').trim() });
    } else {
      const parsed = parseWordLine(`${f[0]} - ${f[1] ?? ''}`);
      out.push(parsed ?? { term: f[0], pos: null, meaning: f[1] ?? '' });
    }
  });
  return out;
}

/** A file's words: .csv by its name, anything else as lines. */
export function parseWordFile(name: string, text: string): WordLine[] {
  return /\.csv$/i.test(name) ? parseCsvWords(text) : parseWordLines(text);
}

/** "Unit 1 – Family" → "unit-1-family.txt" (ASCII only, for every phone's file app). */
export function wordFileName(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'bai-hoc'}.txt`;
}
