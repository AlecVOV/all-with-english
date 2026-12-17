/**
 * Word Form (biến đổi dạng từ), round 11: "beauty (n) — vẻ đẹp → ? (adj)" →
 * beautiful. Every question asks for ONE form of ONE word.
 *
 * Where the pairs come from, best first:
 *   1. both forms are words of the lesson, each with its part of speech
 *      (beauty - noun, beautiful - adjective) and related: linked in the
 *      word families, or one is the other with a familiar suffix;
 *   2. a lesson word and a form from public/words/word-families.json
 *      (WordNet 3.0, filtered: scripts/build-word-families.py).
 *
 * Several right answers of the same part of speech (care → careful /
 * careless, adj): the typing game accepts every one of them; the choice
 * game shows one of them and none of the others among the wrong options;
 * battles only use words with a single answer (their check is one hash).
 */
import { normalizePos } from './wordLine';

/** the four parts of speech word forms move between */
export type FormPos = 'noun' | 'verb' | 'adjective' | 'adverb';
const CODE_TO_POS: Record<string, FormPos> = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };
const POS_TO_CODE: Record<FormPos, string> = { noun: 'n', verb: 'v', adjective: 'a', adverb: 'r' };
const ORDER: FormPos[] = ['noun', 'verb', 'adjective', 'adverb'];
export const FORM_SHORT: Record<FormPos, string> = { noun: 'n', verb: 'v', adjective: 'adj', adverb: 'adv' };

/** "word/pos" → its related forms (word-families.json `forms`) */
export type Families = Readonly<Record<string, readonly string[]>>;

export interface FormWord {
  term: string;
  pos: FormPos;
  meaning?: string | null;
}

export interface WordFormQuestion {
  /** the word given */
  from: FormWord;
  /** the part of speech asked for */
  to: FormPos;
  /** every right answer (lowercase) */
  answers: string[];
  /** the four choices of the choice game (one right answer among them) */
  options: string[];
  /** the right option shown in the choice game */
  shown: string;
  /** the family, for after the answer: beauty (n) → beautiful (adj) → beautifully (adv) */
  chain: FormWord[];
  /** 1: both forms in the lesson; 2: one from the word families */
  source: 1 | 2;
}

/** a lesson's part of speech as one of the four, or null (phrases, idioms, unknown) */
export function formPos(pos: string | null | undefined): FormPos | null {
  const p = normalizePos(pos);
  return p === 'noun' || p === 'verb' || p === 'adjective' || p === 'adverb' ? p : null;
}

const norm = (s: string) => s.normalize('NFC').trim().toLowerCase();
const key = (w: string, pos: FormPos) => `${norm(w)}/${POS_TO_CODE[pos]}`;
function parseKey(k: string): FormWord | null {
  const [w, c] = k.split('/');
  const pos = c ? CODE_TO_POS[c] : undefined;
  return w && pos ? { term: w, pos } : null;
}

/** the forms linked to one word as one part of speech */
export function formsOf(families: Families | null, term: string, pos: FormPos): FormWord[] {
  return (families?.[key(term, pos)] ?? []).map(parseKey).filter((x): x is FormWord => !!x);
}

/** the parts of speech the families know a word as (for a lesson word written without one) */
export function knownPos(families: Families | null, term: string): FormPos[] {
  return ORDER.filter((p) => families && families[key(term, p)]);
}

// ---------- two lesson words: related? (when the families do not link them) ----------

const SUFFIXES = ['ication', 'ation', 'ition', 'tion', 'sion', 'ion', 'ment', 'ness', 'ity', 'ful', 'less', 'ous', 'ious', 'al', 'ial', 'ical', 'ic', 'ive', 'ative', 'able', 'ible', 'ly', 'ally', 'er', 'or', 'ist', 'ance', 'ence', 'ant', 'ent', 'ize', 'ise', 'en', 'ify', 'hood', 'ship', 'dom', 'ish', 'y', 'th', 'ary', 'ism'];

function stems(short: string): Set<string> {
  const out = new Set([short]);
  if (short.endsWith('e')) out.add(short.slice(0, -1));
  if (short.endsWith('y')) {
    out.add(`${short.slice(0, -1)}i`);
    out.add(short.slice(0, -1));
  }
  if (!/[aeiouwxy]$/.test(short)) out.add(short + short.at(-1));
  if (/(de|se)$/.test(short)) {
    out.add(`${short.slice(0, -2)}s`);
    out.add(short.slice(0, -2));
  }
  if (short.endsWith('t')) out.add(`${short.slice(0, -1)}ss`);
  if (short.endsWith('ble')) out.add(`${short.slice(0, -3)}bil`);
  if (short.endsWith('ce')) out.add(`${short.slice(0, -2)}t`);
  return out;
}

/** One word is the other with a familiar suffix (beauty / beautiful, decide / decision). */
export function looksDerived(a: string, b: string): boolean {
  const [short, long] = [norm(a), norm(b)].sort((x, y) => x.length - y.length) as [string, string];
  if (short === long || short.length < 2) return false;
  const st = stems(short);
  return SUFFIXES.some((s) => long.endsWith(s) && st.has(long.slice(0, -s.length)));
}

// ---------- distractors ----------

/** a typical misspelling of a derived word: the y kept, -full, -sion for -tion… (never the word itself) */
export function misspell(answer: string, from: string): string | null {
  const a = norm(answer);
  const f = norm(from);
  const tries: string[] = [];
  if (f.endsWith('y') && a.startsWith(`${f.slice(0, -1)}i`)) tries.push(f + a.slice(f.length)); // beautiful → beautyful
  if (a.endsWith('ful')) tries.push(`${a}l`); // careful → carefull
  if (a.endsWith('fully')) tries.push(`${a.slice(0, -5)}fuly`);
  if (a.endsWith('tion')) tries.push(`${a.slice(0, -4)}sion`);
  if (a.endsWith('sion')) tries.push(`${a.slice(0, -4)}tion`);
  if (a.endsWith('ance')) tries.push(`${a.slice(0, -4)}ence`);
  if (a.endsWith('ence')) tries.push(`${a.slice(0, -4)}ance`);
  if (a.endsWith('ly') && !a.endsWith('ally') && a.length > 4) tries.push(`${a.slice(0, -2)}ally`);
  return tries.find((t) => t !== a && t !== f && /^[a-z]+$/.test(t) && t.length <= a.length + 2) ?? null;
}

// ---------- making the questions ----------

export interface LessonFormWord {
  id?: string;
  term: string;
  meaning: string;
  pos?: string | null;
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** the family around a word (2 steps at most), in noun → verb → adjective → adverb order, 6 at most */
export function familyChain(families: Families | null, start: FormWord, extra: readonly FormWord[] = []): FormWord[] {
  const seen = new Map<string, FormWord>([[key(start.term, start.pos), start]]);
  for (const e of extra) seen.set(key(e.term, e.pos), e);
  let edge = [start, ...extra];
  for (let step = 0; step < 2; step += 1) {
    const next: FormWord[] = [];
    for (const w of edge) {
      for (const f of formsOf(families, w.term, w.pos)) {
        const k = key(f.term, f.pos);
        if (!seen.has(k)) {
          seen.set(k, f);
          next.push(f);
        }
      }
    }
    edge = next;
  }
  return [...seen.values()].sort((x, y) => ORDER.indexOf(x.pos) - ORDER.indexOf(y.pos)).slice(0, 6);
}

/**
 * The Word Form questions of a lesson: at most one per (word, part of speech
 * asked), pairs inside the lesson first, then lesson words with a form from
 * the families. Words without a part of speech use the families' only one.
 */
export function wordFormQuestions(lesson: readonly LessonFormWord[], families: Families | null, opts: { max?: number; rand?: () => number } = {}): WordFormQuestion[] {
  const rand = opts.rand ?? Math.random;
  const words: FormWord[] = [];
  for (const w of lesson) {
    const term = norm(w.term);
    if (!/^[a-z]+$/.test(term)) continue; // single words only
    const pos = formPos(w.pos) ?? (knownPos(families, term).length === 1 ? knownPos(families, term)[0]! : null);
    if (pos) words.push({ term, pos, meaning: w.meaning });
  }
  const inLesson = new Map(words.map((w) => [key(w.term, w.pos), w]));
  const questions: WordFormQuestion[] = [];
  const asked = new Set<string>();

  const add = (from: FormWord, to: FormPos, source: 1 | 2) => {
    const id = `${key(from.term, from.pos)}>${to}`;
    if (asked.has(id) || from.pos === to) return;
    const viaFamilies = formsOf(families, from.term, from.pos).filter((f) => f.pos === to);
    const viaLesson = words.filter((w) => w.pos === to && w.term !== from.term && (viaFamilies.some((f) => f.term === w.term) || looksDerived(from.term, w.term)));
    const answers = [...new Set([...viaLesson, ...viaFamilies].map((f) => f.term))];
    if (!answers.length) return;
    // the shown answer: a lesson word when there is one
    const shown = (viaLesson[0] ?? viaFamilies[0])!.term;
    const chain = familyChain(families, from, viaLesson);
    // wrong options: the family's other forms (wrong part of speech), a misspelling, then other words of that part of speech
    const wrong = new Set<string>();
    for (const c of chain) if (c.pos !== to && c.term !== from.term && !answers.includes(c.term)) wrong.add(c.term);
    const typo = misspell(shown, from.term);
    if (typo && !answers.includes(typo)) wrong.add(typo);
    for (const w of shuffle(words, rand)) if (wrong.size < 6 && w.pos === to && !answers.includes(w.term) && w.term !== from.term) wrong.add(w.term);
    const options = shuffle([shown, ...shuffle([...wrong], rand).slice(0, 3)], rand);
    if (options.length < 2) return;
    asked.add(id);
    questions.push({ from, to, answers, options, shown, chain, source });
  };

  // 1. both forms in the lesson
  for (const a of words) {
    for (const b of words) {
      if (a.term === b.term || a.pos === b.pos) continue;
      const linked = formsOf(families, a.term, a.pos).some((f) => f.term === b.term && f.pos === b.pos) || looksDerived(a.term, b.term);
      if (linked) add(a, b.pos, 1);
    }
  }
  // 2. a lesson word and a form from the families (not already asked)
  for (const a of words) {
    for (const f of formsOf(families, a.term, a.pos)) if (!inLesson.has(key(f.term, f.pos))) add(a, f.pos, 2);
  }

  // one question per word given (the first, best source), lesson pairs first, then shuffled
  const perWord = new Map<string, WordFormQuestion>();
  for (const q of questions) if (!perWord.has(q.from.term)) perWord.set(q.from.term, q);
  const picked = [...perWord.values()];
  const first = shuffle(
    picked.filter((q) => q.source === 1),
    rand,
  );
  const second = shuffle(
    picked.filter((q) => q.source === 2),
    rand,
  );
  return [...first, ...second].slice(0, opts.max ?? 10);
}

/** Is a typed or chosen answer right? (any right form counts) */
export function isRightForm(q: Pick<WordFormQuestion, 'answers'>, answer: string): boolean {
  return q.answers.includes(norm(answer).replace(/\s+/g, ' '));
}

/** "beauty (n)" */
export const formLabel = (w: FormWord) => `${w.term} (${FORM_SHORT[w.pos]})`;

let loading: Promise<Families> | null = null;
/** public/words/word-families.json, fetched once when a page needs it */
export function loadFamilies(): Promise<Families> {
  if (!loading) {
    loading = fetch('/words/word-families.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{ forms?: Families }>;
      })
      .then((j) => j.forms ?? {})
      .catch((e) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}
