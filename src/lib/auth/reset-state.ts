/** What the password reset form shows, as its server actions return it. No server imports. */

export type ResetField = "identifier" | "code" | "password" | "confirm";

export interface ResetState {
  next: string;
  /** "ask" takes a username or email; "code" takes the code and the new password. */
  step: "ask" | "code";
  identifier: string;
  errors: Partial<Record<ResetField, string>>;
  error: string | null;
  notice: string | null;
}

export function resetState(next: string): ResetState {
  return { next, step: "ask", identifier: "", errors: {}, error: null, notice: null };
}
