/**
 * What the six box email code input does with each key, paste and answer
 * (src/site/account/code-input.tsx). Pure, so the tests drive it the way a
 * person types, without a browser.
 */

export const CODE_LENGTH = 6;

export interface CodeInputState {
  /** One digit or "" per box. */
  digits: string[];
  /** The box that should hold focus. */
  focus: number;
  /** Goes up by one each time the focus should move, so the component knows to move it. */
  focusSeq: number;
  /** True once the person changed a box since the last answer; the last answer's error then hides. */
  edited: boolean;
  /** The form's action is running. Boxes do not change while it is. */
  pending: boolean;
  /** The input sent the form itself and no answer has come back yet. */
  awaiting: boolean;
  /** Goes up by one each time the input asks the form to send. */
  submitSeq: number;
  /** Goes up by one each time a code is refused, for the small shake and the focus back on the first box. */
  refusedSeq: number;
}

export type CodeInputAction =
  /** A key or an input event in box `index`: one digit, or what the browser put there (autofill, a phone keyboard). */
  | { type: "type"; index: number; text: string }
  /** Text pasted into box `index`. */
  | { type: "paste"; index: number; text: string }
  | { type: "backspace"; index: number }
  | { type: "delete"; index: number }
  | { type: "move"; index: number }
  /** The form's pending flag changed. `refused` is true when it ended with an error for the code. */
  | { type: "pending"; pending: boolean; refused: boolean };

const empty = (): string[] => Array.from({ length: CODE_LENGTH }, () => "");

export function initialCodeInput(): CodeInputState {
  return { digits: empty(), focus: 0, focusSeq: 0, edited: false, pending: false, awaiting: false, submitSeq: 0, refusedSeq: 0 };
}

/** Only the digits of `text`: spaces, dashes and letters are dropped. */
export const digitsOf = (text: string): string => text.replace(/\D/g, "");

/** The code the hidden input sends: the boxes joined, with nothing between them. */
export const joinedCode = (digits: readonly string[]): string => digits.join("");

export const isComplete = (digits: readonly string[]): boolean => digits.length === CODE_LENGTH && digits.every((d) => /^\d$/.test(d));

const clamp = (index: number) => Math.min(CODE_LENGTH - 1, Math.max(0, index));

/** `digits` with `text`'s digits written from `index` on. A whole code fills every box from the first. */
function place(digits: readonly string[], index: number, text: string): { digits: string[]; focus: number } {
  const typed = digitsOf(text);
  if (typed.length >= CODE_LENGTH) return { digits: typed.slice(0, CODE_LENGTH).split(""), focus: CODE_LENGTH - 1 };
  const next = [...digits];
  let i = index;
  for (const d of typed) {
    if (i >= CODE_LENGTH) break;
    next[i] = d;
    i += 1;
  }
  return { digits: next, focus: clamp(i) };
}

/** A new set of digits from an edit: marks the edit, and asks the form to send when the code just became whole. */
function edit(state: CodeInputState, digits: string[], focus: number): CodeInputState {
  const same = digits.every((d, i) => d === state.digits[i]);
  const wasComplete = isComplete(state.digits);
  const nowComplete = isComplete(digits);
  const send = nowComplete && !wasComplete && !state.awaiting;
  return {
    ...state,
    digits,
    focus,
    focusSeq: state.focusSeq + 1,
    edited: state.edited || !same,
    // A code made whole again after its own send failed to start can be sent again.
    awaiting: send ? true : nowComplete ? state.awaiting : false,
    submitSeq: send ? state.submitSeq + 1 : state.submitSeq,
  };
}

export function codeInputReducer(state: CodeInputState, action: CodeInputAction): CodeInputState {
  if (action.type === "pending") {
    if (action.pending === state.pending) return state;
    if (action.pending) return { ...state, pending: true };
    // An answer came back. A refused code clears the boxes and starts again at the first.
    if (action.refused) {
      return { ...state, pending: false, awaiting: false, edited: false, digits: empty(), focus: 0, focusSeq: state.focusSeq + 1, refusedSeq: state.refusedSeq + 1 };
    }
    return { ...state, pending: false, awaiting: false, edited: false };
  }
  if (action.type === "move") return { ...state, focus: clamp(action.index), focusSeq: state.focusSeq + 1 };
  // Nothing changes while the form is checking a code, so it cannot be sent twice.
  if (state.pending) return state;

  const index = clamp(action.index);
  switch (action.type) {
    case "type": {
      const typed = digitsOf(action.text);
      if (!typed) {
        const next = [...state.digits];
        next[index] = "";
        return edit(state, next, index);
      }
      // A box that held a digit and now holds two: the new one is the one that is not the old.
      const old = state.digits[index];
      if (old && typed.length === 2 && typed.includes(old)) {
        const fresh = typed.startsWith(old) ? typed[1] : typed[0];
        const next = [...state.digits];
        next[index] = fresh;
        return edit(state, next, clamp(index + 1));
      }
      const placed = place(state.digits, index, typed);
      return edit(state, placed.digits, placed.focus);
    }
    case "paste": {
      if (!digitsOf(action.text)) return state;
      const placed = place(state.digits, index, action.text);
      return edit(state, placed.digits, placed.focus);
    }
    case "backspace": {
      // A filled box is cleared; an empty one clears the box before it. Either way the focus moves back.
      const target = state.digits[index] ? index : index - 1;
      if (target < 0) return state;
      const next = [...state.digits];
      next[target] = "";
      return edit(state, next, clamp(index - 1));
    }
    case "delete": {
      const next = [...state.digits];
      next[index] = "";
      return edit(state, next, index);
    }
  }
}
