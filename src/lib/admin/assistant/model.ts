/**
 * The admin assistant's model and request limits, in one place. Sonnet, as
 * the owner asked: quick enough for a sidebar and able to use tools well.
 */

export const ASSISTANT_MODEL = "claude-sonnet-5-5";

/** The most one answer may write, thinking included. */
export const ASSISTANT_MAX_TOKENS = 16_000;

/** Tool rounds in one request before the route stops and says so. */
export const ASSISTANT_MAX_ROUNDS = 6;

/** Medium effort: a few tool calls and a short answer, not a long analysis. */
export const ASSISTANT_EFFORT = "medium" as const;

/** The tag on its usage rows' request id, so its spend can be told apart without a new column. */
export const ASSISTANT_TAG = "admin_assistant";
