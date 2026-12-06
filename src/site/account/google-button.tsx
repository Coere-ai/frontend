import { buttonClass } from "@/site/ui/button";

import { continueWithGoogle } from "./google-action";

/** Google's four color G, at the size of the site's button icons. */
function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="18" height="18" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/**
 * Continue with Google above a form, with "or" under it. The page shows it
 * only while GOOGLE_AUTH=1 (google.ts googleAuthOn). It works before
 * scripts load, as a plain form post.
 */
export function GoogleButton({ next, installId = null }: { next: string; installId?: string | null }) {
  return (
    <div className="mb-6">
      <form action={continueWithGoogle}>
        <input type="hidden" name="next" value={next} />
        {installId ? <input type="hidden" name="installId" value={installId} /> : null}
        <button type="submit" className={buttonClass("secondary", "w-full gap-3")}>
          <GoogleMark />
          Continue with Google
        </button>
      </form>
      <div className="mt-6 flex items-center gap-3 text-[13px] text-neutral-400 dark:text-white/50" aria-hidden="true">
        <span className="h-px flex-1 bg-neutral-200 dark:bg-white/15" />
        or
        <span className="h-px flex-1 bg-neutral-200 dark:bg-white/15" />
      </div>
    </div>
  );
}
