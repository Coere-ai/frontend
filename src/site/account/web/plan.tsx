import { Part } from "./rows";

/** Plan: the person's plan in one line, and nothing about limits or amounts. */
export function Plan({ line }: { line: string }) {
  return (
    <Part title="Plan" line="The plan your account is on.">
      <p className="text-[17px] text-neutral-950 dark:text-white">{line}</p>
    </Part>
  );
}
