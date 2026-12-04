/**
 * Each public request form's fields and checks. Pure and browser safe: the
 * server actions run these on what arrives, and the tests pin them. The
 * caps match the checks on the tables (migration 20261211000000_admin_round,
 * section R).
 */

import { isRoleSlug, type RoleSlug } from "@/site/content/roles";

import { optionalLink, optionalText, requiredEmail, requiredText, type FieldError } from "./fields";

type Get = (name: string) => unknown;
type Read<F extends string, V> = { ok: true; value: V } | { ok: false; errors: Partial<Record<F, FieldError>> };

function done<F extends string, V>(errors: Partial<Record<F, FieldError>>, value: V): Read<F, V> {
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

// Contact ------------------------------------------------------------------------------

export const CONTACT_TOPICS = ["general", "sales", "press", "support", "partnership"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];
export type ContactField = "name" | "email" | "company" | "topic" | "message";

export const CONTACT_CAPS = { name: 100, company: 120, message: 5000 } as const;

export interface ContactRequest {
  name: string;
  email: string;
  company: string | null;
  topic: ContactTopic;
  message: string;
}

export function readContact(get: Get): Read<ContactField, ContactRequest> {
  const errors: Partial<Record<ContactField, FieldError>> = {};
  const name = requiredText(errors, "name", get("name"), CONTACT_CAPS.name);
  const email = requiredEmail(errors, "email", get("email"));
  const company = optionalText(errors, "company", get("company"), CONTACT_CAPS.company);
  const rawTopic = String(get("topic") ?? "general");
  const topic = (CONTACT_TOPICS as readonly string[]).includes(rawTopic) ? (rawTopic as ContactTopic) : null;
  if (!topic) errors.topic = "choice";
  const message = requiredText(errors, "message", get("message"), CONTACT_CAPS.message, true);
  return done(errors, { name, email, company, topic: topic ?? "general", message });
}

// Request access -----------------------------------------------------------------------

export type AccessField = "name" | "email" | "company" | "useCase";

/** The name becomes the personal invite's name, which holds 60 characters. */
export const ACCESS_CAPS = { name: 60, company: 120, useCase: 1000 } as const;

export interface AccessRequest {
  name: string;
  email: string;
  company: string | null;
  useCase: string | null;
}

export function readAccess(get: Get): Read<AccessField, AccessRequest> {
  const errors: Partial<Record<AccessField, FieldError>> = {};
  const name = requiredText(errors, "name", get("name"), ACCESS_CAPS.name);
  const email = requiredEmail(errors, "email", get("email"));
  const company = optionalText(errors, "company", get("company"), ACCESS_CAPS.company);
  const useCase = optionalText(errors, "useCase", get("useCase"), ACCESS_CAPS.useCase, true);
  return done(errors, { name, email, company, useCase });
}

// Careers ------------------------------------------------------------------------------

export type ApplicationField = "role" | "name" | "email" | "link" | "resume" | "why" | "consent";

export const APPLICATION_CAPS = { name: 100, why: 2000 } as const;

/** How long an application and its resume are kept. The privacy policy and the form say the same. */
export const APPLICATION_KEEP_MONTHS = 12;

export interface Application {
  role: RoleSlug;
  name: string;
  email: string;
  link: string | null;
  why: string | null;
}

/** Every field but the resume, which resume.ts checks from its bytes. */
export function readApplication(get: Get): Read<ApplicationField, Application> {
  const errors: Partial<Record<ApplicationField, FieldError>> = {};
  const role = get("role");
  if (!isRoleSlug(role)) errors.role = "choice";
  const name = requiredText(errors, "name", get("name"), APPLICATION_CAPS.name);
  const email = requiredEmail(errors, "email", get("email"));
  const link = optionalLink(errors, "link", get("link"));
  const why = optionalText(errors, "why", get("why"), APPLICATION_CAPS.why, true);
  if (get("consent") !== "yes") errors.consent = "consent";
  return done(errors, { role: isRoleSlug(role) ? role : "software-engineer-intern", name, email, link, why });
}
