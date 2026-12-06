/** What the sign up form shows, as its server actions return it. No server imports, so the client form shares it. */

export type SignUpField = "username" | "email" | "password" | "confirm" | "code" | "growthCode";

export interface SignUpState {
  next: string;
  /** "form" asks for the account; "code" asks for the code sent to the email. */
  step: "form" | "code";
  /** What was typed in the username and email boxes, given back since React resets the form after each submit. */
  username: string;
  email: string;
  /** An invite or referral code typed by hand, given back like the boxes above. */
  growthCode: string;
  /** The masked address the code went to, on the code step. */
  sentTo: string | null;
  errors: Partial<Record<SignUpField, string>>;
  error: string | null;
  notice: string | null;
  /**
   * True when the server found no installed Coere, invite or grant: the form
   * turns into Request access, with the email typed, and no account is made.
   */
  requestAccess?: boolean;
}

export function signUpState(next: string): SignUpState {
  return { next, step: "form", username: "", email: "", growthCode: "", sentTo: null, errors: {}, error: null, notice: null };
}
