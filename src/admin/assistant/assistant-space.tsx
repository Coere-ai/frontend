"use client";

import { useAssistant } from "./store";

/**
 * The page's column. While the assistant is open on a wide screen the page
 * makes room for it, so the sidebar never covers the spot a link lights up.
 * On a narrow screen the sidebar covers the page and steps aside on a jump.
 */
export function AssistantSpace({ children }: { children: React.ReactNode }) {
  const { open } = useAssistant();
  return <main className={`min-w-0 flex-1 transition-[padding] duration-200 ${open ? "lg:pr-[var(--admin-assistant-w,400px)]" : ""}`}>{children}</main>;
}
