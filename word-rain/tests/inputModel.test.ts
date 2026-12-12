import { describe, expect, it } from 'vitest';
import { followField, inputValue, listenSubmitAction } from '../app/utils/inputModel';
import { voiceStatusOf } from '../app/composables/useSpeech';

/** A fake text field and the events a Samsung keyboard sends while typing "apple". */
function samsungTyping(word: string) {
  const field = { value: '' };
  const events: Array<{ type: string; target: typeof field }> = [{ type: 'compositionstart', target: field }];
  for (const ch of word) {
    field.value += ch;
    // snapshot: the event sees the value at that moment
    const at = { value: field.value };
    events.push({ type: 'compositionupdate', target: at }, { type: 'input', target: at });
  }
  return { field, events };
}

describe('followField (PixelInput model during IME composition)', () => {
  it('updates on every input event inside a composition, before compositionend', () => {
    const seen: string[] = [];
    const handle = followField((v) => seen.push(v));
    const { events } = samsungTyping('apple');
    for (const e of events) handle(e);
    // no compositionend yet (the student has not pressed space or Enter)
    expect(seen).toEqual(['a', 'ap', 'app', 'appl', 'apple']);
  });

  it('what Vue v-model did: nothing until compositionend (the bug)', () => {
    let model = '';
    let composing = false;
    const vModel = (e: { type: string; target: { value: string } }) => {
      if (e.type === 'compositionstart') composing = true;
      if (e.type === 'compositionend') {
        composing = false;
        model = e.target.value;
      }
      if (e.type === 'input' && !composing) model = e.target.value;
    };
    const { events } = samsungTyping('apple');
    for (const e of events) vModel(e);
    expect(model).toBe('');
  });

  it('compositionend after the last input changes nothing more', () => {
    const seen: string[] = [];
    const handle = followField((v) => seen.push(v));
    const { events, field } = samsungTyping('cat');
    for (const e of events) handle(e);
    handle({ type: 'compositionend', target: field });
    expect(seen).toEqual(['c', 'ca', 'cat']);
  });

  it('ignores events without a text field', () => {
    expect(inputValue({ type: 'input', target: null })).toBeNull();
    expect(inputValue({ type: 'input', target: { value: 'x' } })).toBe('x');
  });
});

describe('listenSubmitAction (Nghe chép: Enter / Gửi)', () => {
  it('submits whatever is in the field, read from the field itself', () => {
    // mid-composition on a phone: the field holds "apple" even if a model lagged at ""
    const { field, events } = samsungTyping('apple');
    const laggingModel = '';
    expect(events.length).toBeGreaterThan(0);
    expect(listenSubmitAction(field.value, true)).toBe('submit');
    expect(listenSubmitAction(laggingModel, true)).toBe('ignore');
  });

  it('empty field: replay on a computer, nothing on a touch screen', () => {
    expect(listenSubmitAction('', false)).toBe('replay');
    expect(listenSubmitAction('   ', false)).toBe('replay');
    expect(listenSubmitAction('', true)).toBe('ignore');
  });
});

describe('voiceStatusOf', () => {
  it('tells loading, ready, no English voice and unsupported apart', () => {
    expect(voiceStatusOf(false, [])).toBe('unsupported');
    expect(voiceStatusOf(true, [])).toBe('loading');
    expect(voiceStatusOf(true, [{ lang: 'vi-VN', name: 'vi' }])).toBe('no-english');
    expect(voiceStatusOf(true, [{ lang: 'vi-VN', name: 'vi' }, { lang: 'en_GB', name: 'en' }])).toBe('ready');
  });
});
