import { describe, expect, it } from 'vitest';
import { pickEnglishVoice } from '../app/composables/useSpeech';

const v = (lang: string, name = lang, localService = true) => ({ lang, name, localService });

describe('pickEnglishVoice', () => {
  it('prefers en-US, then en-GB, then any English', () => {
    expect(pickEnglishVoice([v('vi-VN'), v('en-AU'), v('en-GB'), v('en-US')])?.lang).toBe('en-US');
    expect(pickEnglishVoice([v('vi-VN'), v('en-AU'), v('en-GB')])?.lang).toBe('en-GB');
    expect(pickEnglishVoice([v('fr-FR'), v('en-IN')])?.lang).toBe('en-IN');
  });

  it('accepts underscore and bare "en" language tags (Android)', () => {
    expect(pickEnglishVoice([v('vi_VN'), v('en_US')])?.lang).toBe('en_US');
    expect(pickEnglishVoice([v('en')])?.lang).toBe('en');
  });

  it('prefers an on-device voice over a network one', () => {
    expect(pickEnglishVoice([v('en-US', 'cloud', false), v('en-US', 'local', true)])?.name).toBe('local');
  });

  it('returns null when there is no English voice, so nothing is spoken', () => {
    expect(pickEnglishVoice([v('vi-VN'), v('fr-FR')])).toBeNull();
    expect(pickEnglishVoice([])).toBeNull();
    expect(pickEnglishVoice([v('eng-x')])).toBeNull();
  });
});
