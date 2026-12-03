import Link from "@/site/i18n/link";
import { ChromeMark } from "@/site/ui/icons/chrome-mark";
import { buttonClass } from "@/site/ui/button";
import { Underlined } from "@/site/ui/underlined";

/**
 * The sign up gate's closed state (docs/accounts.md 3.1): the account is
 * made from Coere in Chrome, so the page asks for it first. A funnel step,
 * not a lock: the real limits on making accounts stay where they were.
 */
export function InstallFirst({ storeHref, invite, signIn }: { storeHref: string; invite: boolean; signIn: string }) {
  return (
    <div>
      <a href={storeHref} className={buttonClass("primary", "h-12 w-full px-6 text-[16px]")}>
        <ChromeMark size={20} />
        Add to Chrome
      </a>
      <p className="mt-5 text-[15px] leading-relaxed text-neutral-500 dark:text-white/65">Already installed? Click Coere in the Chrome toolbar.</p>
      {invite ? (
        <p className="mt-6 border-t border-neutral-200 pt-5 text-[15px] leading-relaxed text-neutral-950 dark:border-white/10 dark:text-white">
          Your invite is saved in this browser. It is added when you make your account.
        </p>
      ) : null}
      <p className="mt-8 text-center text-[14px] text-neutral-500 dark:text-white/60">
        Already have an account?{" "}
        <Link href={signIn} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Sign in</Underlined>
        </Link>
      </p>
    </div>
  );
}
