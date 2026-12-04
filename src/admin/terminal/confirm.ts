/**
 * The terminal's confirmation step. Anything that changes state prints
 * exactly what will change, then asks "Are you sure? [y/N]". Only y or yes
 * runs it; Enter on its own, any other answer, Ctrl+C and Esc cancel. Pure,
 * so the tests pin which answers run.
 */

export const QUESTION = "Are you sure? [y/N]";
export const CANCELLED = "Cancelled. Nothing changed.";

/** True only for y or yes, in any case, with spaces around ignored. */
export function isYes(answer: string): boolean {
  return /^(y|yes)$/i.test(answer.trim());
}

export interface Ask {
  /** What will change, one line each. */
  lines: string[];
}

/**
 * A question waiting for its answer. `ask` returns a promise the terminal
 * settles with the next line typed; `answer` settles it. A second question
 * while one waits cancels the first, so a stale answer never runs anything.
 */
export class Confirmer {
  private waiting: ((typed: string | null) => void) | null = null;

  get pending(): boolean {
    return this.waiting !== null;
  }

  /** A y/N question: true only on y or yes. */
  ask(): Promise<boolean> {
    return this.askText().then((typed) => typed !== null && isYes(typed));
  }

  /** A question answered with text, such as a username to type: the line typed, or null when cancelled. */
  askText(): Promise<string | null> {
    this.cancel();
    return new Promise<string | null>((resolve) => {
      this.waiting = resolve;
    });
  }

  /** Settles the question with what was typed. Returns whether it was a yes. */
  answer(typed: string): boolean {
    const settle = this.waiting;
    this.waiting = null;
    if (!settle) return false;
    settle(typed);
    return isYes(typed);
  }

  cancel(): void {
    const settle = this.waiting;
    this.waiting = null;
    settle?.(null);
  }
}

/** The question a deletion asks, naming what to type. */
export const typeToConfirm = (noun: string) => `Type the ${noun} to confirm:`;
export const NO_MATCH = "That does not match. Nothing changed.";
