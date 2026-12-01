/**
 * What the sign in form shows, as the server actions return it. Shared by the
 * actions and the client form, so it holds no server imports.
 */

export type SignInField = "username" | "password" | "code" | "email";

/**
 * "password" asks for a username or email and the password. "code" asks for
 * the code sent on a new device. "add_email" and "add_email_code" are for an
 * account made before email codes, which adds an email at its next sign in.
 */
export type SignInStep = "password" | "code" | "add_email" | "add_email_code";

export interface SignInState {
  step: SignInStep;
  /** What was typed in the username or email box, given back when the form resets. */
  username: string;
  /** What was typed in the add an email box. */
  email: string;
  /** Where to go after signing in, already checked by safeNext. */
  next: string;
  /** The masked address a code went to. */
  sentTo: string | null;
  error: string | null;
  notice: string | null;
  /** Which field the error belongs to; none means it is about the whole form. */
  field: SignInField | null;
}

export function signInState(next: string): SignInState {
  return { step: "password", username: "", email: "", next, sentTo: null, error: null, notice: null, field: null };
}
