import "server-only";

import { loadCost } from "@/lib/admin/cost-load";
import { loadDeletionPreview } from "@/lib/admin/deletion-preview";
import { loadEmail } from "@/lib/admin/email";
import { loadGrowth, loadReferrals } from "@/lib/admin/growth";
import { readReferralStatus } from "@/lib/admin/growth-rows";
import { loadInterested } from "@/lib/admin/interested";
import { loadInvites } from "@/lib/admin/invites";
import { loadLimits } from "@/lib/admin/limits-load";
import { lookupAccounts } from "@/lib/admin/lookup";
import { loadOrgs } from "@/lib/admin/orgs";
import { loadAccess, loadHiring, loadInbox } from "@/lib/admin/requests";
import { loadRetention } from "@/lib/admin/retention";
import { loadSecurity } from "@/lib/admin/security";
import { loadActivity, loadStatistics } from "@/lib/admin/statistics";
import { loadUsers } from "@/lib/admin/users";

import { getTemplate, listTemplates, MigrationMissing, previewAudience } from "@/lib/email/campaign/server";
import { loadStudio } from "@/lib/email/campaign/studio";

import type { EmailToolDeps } from "./email-tools";
import type { AssistantDeps } from "./tools";

/** The Email page's readers, for the email tools. Null templates before the campaign migration. */
const EMAIL_DEPS: EmailToolDeps = {
  templates: () =>
    listTemplates().catch((e) => {
      if (e instanceof MigrationMissing) return null;
      throw e;
    }),
  template: async (id) => {
    const t = await getTemplate(id).catch((e) => {
      if (e instanceof MigrationMissing) return null;
      throw e;
    });
    return t ? { id: t.id, name: t.name, subject: t.subject, preheader: t.preheader, updatedAt: t.updatedAt, html: t.html, text: t.text } : null;
  },
  audience: (spec) => previewAudience(spec),
  setup: () => loadStudio(),
};

/**
 * The assistant's tools read through the same loaders as the admin data
 * routes, so they see exactly what the pages show and nothing more.
 */
export const SERVER_DEPS: AssistantDeps = {
  statistics: loadStatistics,
  activity: (range) => loadActivity(range, "UTC"),
  growth: (range) => loadGrowth(range),
  retention: (range) => loadRetention(range, 12),
  cost: (range) => loadCost(range),
  limits: loadLimits,
  security: (days) => loadSecurity(days),
  email: (days) => loadEmail(days),
  users: () => loadUsers({ sort: "joined", window: "all", query: "", after: null }),
  organizations: loadOrgs,
  interested: (list) => loadInterested(list),
  lookup: (q) => lookupAccounts(q),
  invites: () => loadInvites(),
  referrals: (status) => loadReferrals(readReferralStatus(status), null),
  deletionPreview: (id) => loadDeletionPreview(id),
  inbox: loadInbox,
  access: loadAccess,
  hiring: loadHiring,
  today: () => new Date().toISOString().slice(0, 10),
  emailTools: EMAIL_DEPS,
};
