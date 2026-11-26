"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * A submit button that asks first, for the steps on /account that sign a
 * browser out, delete the memory backup or hand over admin rights. Without
 * scripts the form still submits, so the page works before it loads. Any
 * other button attribute (name, value, disabled) passes through.
 */
export function ConfirmButton({
  question,
  className,
  children,
  ...button
}: { question: string; className: string; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick" | "className" | "children">) {
  return (
    <button type="submit" {...button} className={className} onClick={(e) => (window.confirm(question) ? undefined : e.preventDefault())}>
      {children}
    </button>
  );
}
