import { describe, expect, it } from 'vitest';
import { formatWordLine, formatWordLines, normalizePos, parseWordLine, parseWordLines, posShort, splitPosFromMeaning } from '../app/utils/wordLine';

describe('parseWordLine: the new three-part format', () => {
  it('reads term - part of speech - meaning', () => {
    expect(parseWordLine('sightseeing - noun - the activity of visiting interesting places as a tourist')).toEqual({
      term: 'sightseeing',
      pos: 'noun',
      meaning: 'the activity of visiting interesting places as a tourist',
    });
    expect(parseWordLine('give up - phrasal verb - từ bỏ')).toEqual({ term: 'give up', pos: 'phrasal verb', meaning: 'từ bỏ' });
  });

  it('cuts at the first two separators: the meaning may hold " - "', () => {
    expect(parseWordLine('beauty - n - vẻ đẹp - sắc đẹp')).toEqual({ term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp - sắc đẹp' });
  });

  it('takes –, —, | and Tab as separators, and any short form of the part of speech', () => {
    expect(parseWordLine('beautiful – adj – đẹp')).toEqual({ term: 'beautiful', pos: 'adjective', meaning: 'đẹp' });
    expect(parseWordLine('run | (v) | chạy')).toEqual({ term: 'run', pos: 'verb', meaning: 'chạy' });
    expect(parseWordLine('happily\tADV.\tmột cách vui vẻ')).toEqual({ term: 'happily', pos: 'adverb', meaning: 'một cách vui vẻ' });
    expect(parseWordLine('nhà\tdanh từ\thouse')).toEqual({ term: 'nhà', pos: 'noun', meaning: 'house' });
  });

  it('a Tab row from Excel keeps an unknown part of speech as written', () => {
    expect(parseWordLine('though\tlinking word\tmặc dù')).toEqual({ term: 'though', pos: 'linking word', meaning: 'mặc dù' });
  });

  it('reads the "-" placeholders of the .txt files back', () => {
    expect(parseWordLine('kick - - - đá')).toEqual({ term: 'kick', pos: null, meaning: 'đá' });
    expect(parseWordLine('kick - - đá')).toEqual({ term: 'kick', pos: null, meaning: 'đá' });
    expect(parseWordLine('zzz - - - -')).toEqual({ term: 'zzz', pos: null, meaning: '' });
    expect(parseWordLine('beauty - noun - -')).toEqual({ term: 'beauty', pos: 'noun', meaning: '' });
  });
});

describe('parseWordLine: lines typed before round 11', () => {
  it('two parts: term - meaning, no part of speech', () => {
    expect(parseWordLine('apple - quả táo')).toEqual({ term: 'apple', pos: null, meaning: 'quả táo' });
    expect(parseWordLine('apple | quả táo')).toEqual({ term: 'apple', pos: null, meaning: 'quả táo' });
  });

  it('takes the part of speech out of the start of the meaning', () => {
    expect(parseWordLine('apple - (n) quả táo')).toEqual({ term: 'apple', pos: 'noun', meaning: 'quả táo' });
    expect(parseWordLine('run - v. chạy')).toEqual({ term: 'run', pos: 'verb', meaning: 'chạy' });
    expect(parseWordLine('beautiful - (adj): đẹp')).toEqual({ term: 'beautiful', pos: 'adjective', meaning: 'đẹp' });
    expect(parseWordLine('look after - (phr v) chăm sóc')).toEqual({ term: 'look after', pos: 'phrasal verb', meaning: 'chăm sóc' });
    expect(parseWordLine('take off - phr. v. cất cánh')).toEqual({ term: 'take off', pos: 'phrasal verb', meaning: 'cất cánh' });
    expect(parseWordLine('tall - (a) cao')).toEqual({ term: 'tall', pos: 'adjective', meaning: 'cao' });
  });

  it('leaves a meaning alone when its start is not a part of speech', () => {
    expect(parseWordLine('Mr - Mr. Smith is here')).toEqual({ term: 'Mr', pos: null, meaning: 'Mr. Smith is here' });
    expect(parseWordLine('dozen - (12) một tá')).toEqual({ term: 'dozen', pos: null, meaning: '(12) một tá' });
    expect(parseWordLine('article - a cái, một')).toEqual({ term: 'article', pos: null, meaning: 'a cái, một' });
  });

  it('a middle part that is not a part of speech means two parts (documented: write well-known without spaces)', () => {
    expect(parseWordLine('well - known - nổi tiếng')).toEqual({ term: 'well', pos: null, meaning: 'known - nổi tiếng' });
    expect(parseWordLine('present - quà tặng - món quà')).toEqual({ term: 'present', pos: null, meaning: 'quà tặng - món quà' });
  });

  it('keeps hyphens inside words and meanings', () => {
    expect(parseWordLine('well-known - adj - nổi tiếng')).toEqual({ term: 'well-known', pos: 'adjective', meaning: 'nổi tiếng' });
    expect(parseWordLine('x-ray - tia X-quang')).toEqual({ term: 'x-ray', pos: null, meaning: 'tia X-quang' });
    expect(parseWordLine('hand-craft')).toEqual({ term: 'hand-craft', pos: null, meaning: '' });
  });

  it('trims spaces, skips empty lines, keeps Vietnamese letters as typed (NFC)', () => {
    expect(parseWordLine('   ')).toBeNull();
    expect(parseWordLine('  rice   -   noun   -   cơm, gạo  ')).toEqual({ term: 'rice', pos: 'noun', meaning: 'cơm, gạo' });
    const decomposed = 'quả táo'.normalize('NFD');
    expect(parseWordLine(`apple - ${decomposed}`)?.meaning).toBe('quả táo');
    expect(parseWordLines('﻿apple - quả táo\r\n\r\n\nbanana - (n) quả chuối\r\n')).toEqual([
      { term: 'apple', pos: null, meaning: 'quả táo' },
      { term: 'banana', pos: 'noun', meaning: 'quả chuối' },
    ]);
  });
});

describe('normalizePos and posShort', () => {
  it('gathers every spelling into the standard set', () => {
    const cases: Record<string, string> = {
      n: 'noun',
      'n.': 'noun',
      '(n)': 'noun',
      N: 'noun',
      'danh từ': 'noun',
      'Tính từ': 'adjective',
      'động từ': 'verb',
      'trạng từ': 'adverb',
      'cụm động từ': 'phrasal verb',
      'phr v': 'phrasal verb',
      'phr.v.': 'phrasal verb',
      prep: 'preposition',
      conj: 'conjunction',
      pron: 'pronoun',
      det: 'determiner',
      interj: 'interjection',
      idiom: 'idiom',
      phrase: 'phrase',
    };
    for (const [input, out] of Object.entries(cases)) expect(normalizePos(input), input).toBe(out);
    expect(normalizePos('a')).toBeNull();
    expect(normalizePos('known')).toBeNull();
    expect(normalizePos('')).toBeNull();
  });

  it('shows a short tag', () => {
    expect(posShort('noun')).toBe('(n)');
    expect(posShort('phrasal verb')).toBe('(phr v)');
    expect(posShort('linking word')).toBe('(linking word)');
    expect(posShort(null)).toBe('');
  });
});

describe('formatWordLine', () => {
  it('writes term - pos - meaning, "-" for what is missing, one line each', () => {
    expect(formatWordLine({ term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp' })).toBe('beauty - noun - vẻ đẹp');
    expect(formatWordLine({ term: 'kick', pos: null, meaning: 'đá' })).toBe('kick - - - đá');
    expect(formatWordLine({ term: 'tree', pos: 'noun', meaning: 'a tall\nplant  with\ta trunk' })).toBe('tree - noun - a tall plant with a trunk');
    expect(formatWordLines([])).toBe('');
  });

  it('round-trips through the parser', () => {
    const words = [
      { term: 'sightseeing', pos: 'noun', meaning: 'the activity of visiting - places' },
      { term: 'kick', pos: null, meaning: 'đá' },
      { term: 'give up', pos: 'phrasal verb', meaning: 'từ bỏ' },
      { term: 'well-known', pos: 'adjective', meaning: 'nổi tiếng' },
    ];
    expect(parseWordLines(formatWordLines(words))).toEqual(words);
  });
});

describe('splitPosFromMeaning ("Tách loại từ")', () => {
  it('finds a part of speech at the start of an old meaning', () => {
    expect(splitPosFromMeaning('(n) quả táo')).toEqual({ pos: 'noun', meaning: 'quả táo' });
    expect(splitPosFromMeaning('adj. đẹp')).toEqual({ pos: 'adjective', meaning: 'đẹp' });
    expect(splitPosFromMeaning('quả táo')).toBeNull();
    expect(splitPosFromMeaning('(n)')).toBeNull(); // nothing would be left of the meaning
  });
});

describe('files: .csv from Excel, file names', async () => {
  const { parseCsvWords, parseWordFile, wordFileName } = await import('../app/utils/wordLine');

  it('reads term, part of speech, meaning with a header, quotes and either separator', () => {
    const csv = 'Term,Type,Meaning\r\nbeauty,noun,vẻ đẹp\r\n"give up",phr v,"từ bỏ, bỏ cuộc"\r\nrun,,chạy\r\n';
    expect(parseCsvWords(csv)).toEqual([
      { term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp' },
      { term: 'give up', pos: 'phrasal verb', meaning: 'từ bỏ, bỏ cuộc' },
      { term: 'run', pos: null, meaning: 'chạy' },
    ]);
    expect(parseCsvWords('apple;(n) quả táo\nhappy;vui')).toEqual([
      { term: 'apple', pos: 'noun', meaning: 'quả táo' },
      { term: 'happy', pos: null, meaning: 'vui' },
    ]);
  });

  it('a .txt goes through the line parser, a .csv through the CSV one', () => {
    expect(parseWordFile('Unit1.TXT', 'beauty - noun - vẻ đẹp')).toEqual([{ term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp' }]);
    expect(parseWordFile('list.csv', 'beauty,noun,vẻ đẹp')).toEqual([{ term: 'beauty', pos: 'noun', meaning: 'vẻ đẹp' }]);
  });

  it('names the download after the lesson, ASCII only', () => {
    expect(wordFileName('Unit 1 – Gia đình & Bạn bè')).toBe('unit-1-gia-dinh-ban-be.txt');
    expect(wordFileName('!!!')).toBe('bai-hoc.txt');
  });
});
