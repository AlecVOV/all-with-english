/**
 * Typing on phones. Samsung Keyboard (and Gboard with suggestions on) types
 * even plain Latin words as an IME "composition": compositionstart, then an
 * input event per letter, then compositionend only at a space, Enter or a
 * suggestion tap. Vue's v-model skips every input event inside a composition,
 * so the game saw an empty answer: no target highlight, and "Gửi" sent stale
 * text. These helpers follow the field on every event instead.
 */

interface ValueTarget {
  value: string;
}
interface InputEventLike {
  type: string;
  target: unknown;
}

const hasValue = (t: unknown): t is ValueTarget => !!t && typeof (t as ValueTarget).value === 'string';

/**
 * The field's text after an input/compositionend event, composing or not.
 * Null for an event that does not come from a text field.
 */
export function inputValue(e: InputEventLike): string | null {
  return hasValue(e.target) ? e.target.value : null;
}

/** Events after which the model must match the field (compositionstart/update change nothing yet). */
export const SYNC_EVENTS = ['input', 'compositionend'] as const;

/**
 * A model that follows a field the way PixelInput does: every input event
 * counts, including those inside a composition. For tests and the key debugger.
 */
export function followField(onChange: (value: string) => void) {
  let last = '';
  return (e: InputEventLike) => {
    if (!(SYNC_EVENTS as readonly string[]).includes(e.type)) return;
    const v = inputValue(e);
    if (v === null || v === last) return;
    last = v;
    onChange(v);
  };
}

export type ListenSubmit = 'submit' | 'replay' | 'ignore';

/**
 * What Enter / "Gửi" does in the listening game. `value` is read from the
 * field itself, never from a model that might lag behind the keyboard.
 * Empty: on a computer Enter replays the word (a shortcut); on a touch screen
 * it does nothing, since a phone keyboard's Enter is how the answer is sent
 * and replaying there hid every answer. Replay on phones is the 🔊 button.
 */
export function listenSubmitAction(value: string, touch: boolean): ListenSubmit {
  if (value.trim()) return 'submit';
  return touch ? 'ignore' : 'replay';
}

/** A touch screen without a mouse (phones, tablets): there the keyboard is on screen. */
export function isTouchDevice(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}
