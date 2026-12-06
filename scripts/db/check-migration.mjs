// npm run db:check
//
// Proves the migrations in supabase/migrations run in order on a blank
// project, run again without changing anything, and build what
// docs/accounts.md asks for. It boots PGlite (Postgres compiled to
// WebAssembly, so no server is needed), adds stand ins for what Supabase
// provides, runs the migrations twice, then exercises every function and
// policy. Exits non zero on any failure.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { checkCostReaders, checkDailyRows, checkSpendColumns, checkSpendKept, checkSpendLocked, checkSpendReserve, checkSpendResolution, setSpendValues } from "./checks-spend.mjs";
import { checkCreateOrganization, checkDeviceAuth, checkSignUp } from "./checks-accounts.mjs";
import { checkInterestKept, checkInterestTables } from "./checks-interest.mjs";
import { checkLimitColumns, checkLimitResolution, checkOwnLimitsLocked, checkSameFingerprint, schemaFingerprint } from "./checks-limits.mjs";
import { checkOrganizationRows, checkOwnRows, checkServerWrites, checkStorage } from "./checks-rls.mjs";
import { checkAdminReaders, checkAppEvents, checkInvites, checkMemoryTotals, checkRecordUsage } from "./checks-totals.mjs";
import { checkHoldColumns, checkLiveHolds, checkUpgradeKeepsHolds } from "./checks-holds.mjs";
import { checkAppEventsCapped, checkBatchPending, checkExpiredHolds, checkFirstBuildBudget, checkSettleCall, checkSignUpLimit, checkStoreBatch } from "./checks-proxy.mjs";
import { checkActivity } from "./checks-activity.mjs";
import { checkAdminPeople } from "./checks-admin-people.mjs";
import { checkCallReplay } from "./checks-replay.mjs";
import { checkCloudReplay } from "./checks-cloud-replay.mjs";
import { checkShareUsage } from "./checks-share-usage.mjs";
import { checkSecurityCore } from "./checks-security.mjs";
import { checkEmailAuth } from "./checks-email-auth.mjs";
import { checkSpendCap } from "./checks-spend-cap.mjs";
import { checkSpendingReaders } from "./checks-admin-readers.mjs";
import { checkAuditFixes } from "./checks-audit-fixes.mjs";
import { checkGrowth } from "./checks-growth.mjs";
import { checkAdminRound, checkInviteHolds } from "./checks-admin-round.mjs";
import { checkRequests } from "./checks-requests.mjs";
import { checkDevErrors } from "./checks-dev-errors.mjs";
import { checkMemoryReset } from "./checks-memory-reset.mjs";
import { checkDevRound } from "./checks-dev-round.mjs";
import { checkThinV4 } from "./checks-thin-v4.mjs";
import { checkThinChats } from "./checks-thin-chats.mjs";
import { checkThinContext } from "./checks-thin-context.mjs";
import { checkFullReset } from "./checks-full-reset.mjs";
import { checkThinAdmin } from "./checks-thin-admin.mjs";
import { checkGoogleAvatar } from "./checks-google-avatar.mjs";
import { checkDeviceAccounts, checkDeviceAccountsUpgrade } from "./checks-device-accounts.mjs";
import { checkGoogleHook } from "./checks-google-hook.mjs";
import { checkBilling } from "./checks-billing.mjs";
import { bootDatabase, check, equal, failureCount, one, passCount } from "./harness.mjs";

// In the order they run. The first builds the whole database; each later one only adds to it.
const MIGRATIONS = ["20261103000000_coere.sql", "20261124000000_build_lane_holds.sql", "20261125000000_proxy_settle.sql", "20261126000000_call_replay.sql", "20261126100000_activity.sql", "20261126300000_admin_people.sql", "20261201000000_share_usage_readers.sql", "20261202000000_admin_peak_last_hour.sql", "20261203000000_security_core.sql", "20261203100000_email_auth.sql", "20261203200000_spend_cap.sql", "20261203300000_admin_readers.sql", "20261204000000_audit_fixes.sql", "20261210000000_growth.sql", "20261211000000_admin_round.sql", "20261212000000_dev_round.sql", "20261213000000_thin_v4.sql", "20261214000000_full_reset.sql", "20261215000000_google_avatar.sql", "20261216000000_device_accounts.sql", "20261217000000_google_sign_up_hook.sql", "20261217100000_billing.sql", "20261217200000_plans_ultra.sql", "20261217300000_dev_errors_server.sql"].map((name) =>
  fileURLToPath(new URL(`../../supabase/migrations/${name}`, import.meta.url)),
);

async function migrate(db, files, run) {
  try {
    for (const sql of files) await db.exec(sql);
    check(`migration run ${run}`, true);
  } catch (error) {
    check(`migration run ${run}`, false, error.message);
    throw error;
  }
}

async function main() {
  const sql = await Promise.all(MIGRATIONS.map((file) => readFile(file, "utf8")));
  const db = await bootDatabase();
  await migrate(db, sql, 1);
  const first = await schemaFingerprint(db);
  await migrate(db, sql, 2);
  checkSameFingerprint("a second run changes nothing", first, await schemaFingerprint(db));
  equal("seeds are not doubled", await one(db, "plans", "select count(*)::int from public.plans"), 4);
  equal("the bucket is private", await one(db, "bucket", "select public from storage.buckets where id = 'memory'"), false);

  // The plan rules below are checked with the $10 ceiling raised to its $1,000 top, so it never binds
  // first; checks-spend-cap.mjs checks the ceiling itself on a database of its own.
  await db.query(`update public.site_settings set value = '{"micros": 1000000000}' where key = 'spend.monthly_ceiling'`);

  await checkSignUp(db);
  // Profile pictures from Google (file 19).
  await checkGoogleAvatar(db);
  await checkDeviceAuth(db);
  const org = await checkCreateOrganization(db);
  await checkRecordUsage(db, org);
  await checkLimitColumns(db);
  await checkLimitResolution(db);
  await checkOwnLimitsLocked(db);
  await checkSpendColumns(db);
  await checkDailyRows(db);
  await checkSpendResolution(db);
  await checkSpendReserve(db);
  await checkHoldColumns(db);
  await checkLiveHolds(db);
  await checkSettleCall(db);
  await checkStoreBatch(db);
  await checkFirstBuildBudget(db);
  await checkBatchPending(db);
  await checkSignUpLimit(db);
  await checkAppEventsCapped(db);
  await checkExpiredHolds(db);
  await checkCallReplay(db);
  await checkCloudReplay(db);
  await checkCostReaders(db);
  await checkSpendLocked(db);
  await checkAppEvents(db, org);
  await checkInvites(db, org);
  await checkMemoryTotals(db, org);
  await checkAdminReaders(db);
  await checkOwnRows(db);
  await checkOrganizationRows(db, org);
  await checkStorage(db);
  await checkServerWrites(db);
  await checkInterestTables(db);
  await checkMemoryReset(db);

  // A third run over real rows must keep them all.
  await setSpendValues(db);
  const before = await schemaFingerprint(db);
  await migrate(db, sql, 3);
  checkSameFingerprint("a third run over real rows changes nothing", before, await schemaFingerprint(db));
  equal("a rerun keeps the accounts", await one(db, "profiles", "select count(*)::int from public.profiles"), 3);
  await checkInterestKept(db);
  await checkSpendKept(db);

  await db.close();

  // The second migration over a database that already runs the first, as on the live site.
  await checkUpgradeKeepsHolds(bootDatabase, sql, checkSignUp);

  // The activity counts, on a database of their own, then over rows from before them.
  await checkActivity(bootDatabase, sql, MIGRATIONS.findIndex((file) => file.endsWith("_activity.sql")));

  // The admin people list and the Statistics levels, on a database of their own.
  await checkAdminPeople(bootDatabase, sql);

  // No admin function gives a person who turned usage statistics off a feature count.
  await checkShareUsage(bootDatabase, sql);

  // The shared limiter, the security log, blocks and lifts, on a database of their own.
  await checkSecurityCore(bootDatabase, sql);

  // Email codes, one account per device, trusted devices and the email log, on a database of their own.
  await checkEmailAuth(bootDatabase, sql);

  // The $10 a month ceiling and the hard hold rule, on a database of their own.
  await checkSpendCap(bootDatabase, sql);

  // The Spending page's split by kind of call.
  await checkSpendingReaders(bootDatabase, sql);

  // The security audit's fixes: the first build budget's holds and batches, and the security counts.
  await checkAuditFixes(bootDatabase, sql);

  // Invites, referrals, installs, Premium's ceiling, measures and the Growth and Retention readers.
  await checkGrowth(bootDatabase, sql);

  // The admin round: email templates, campaigns, Resend events and suppressions.
  await checkAdminRound(bootDatabase, sql);

  // Invite only: the use a sign up holds while its account is made (section I of the admin round).
  await checkInviteHolds(bootDatabase, sql);

  // Contact, access and hiring requests, the resume bucket and their upkeep (section R of the admin round).
  await checkRequests(bootDatabase, sql);

  // Browser errors from the site and the extension, grouped, resolved and kept 30 days (section E of the dev round).
  await checkDevErrors(bootDatabase, sql);
  // Developer accounts: the flag only the server writes (section V of the dev round). It runs the
  // dev round as the last file, so it gets the files up to that one.
  await checkDevRound(bootDatabase, sql.slice(0, MIGRATIONS.findIndex((file) => file.endsWith("_dev_round.sql")) + 1));
  // Thin v4's cloud tables: chats, memory files, builds, leases and frame sessions (file 17). Both run
  // file 17 again as the last file, so they get the files up to that one.
  const thin = MIGRATIONS.findIndex((file) => file.endsWith("_thin_v4.sql"));
  await checkThinV4(bootDatabase, sql.slice(0, thin + 1));
  // File 17's chat writes (section T12): the batch read, the write, the plan limit and the delete.
  await checkThinChats(bootDatabase, sql.slice(0, thin + 1));
  // File 17's importing and Recall functions (section T13): receipts, sends recorded later, chat vectors.
  await checkThinContext(bootDatabase, sql.slice(0, thin + 1));
  // File 17's section T15: the cloud's security kinds, the frame session check, Reset memory over the thin tables and the Builds reads.
  await checkThinAdmin(bootDatabase, sql.slice(0, thin + 1));
  // Reset everything: what Reset memory does plus the thin v4 rows, with and without file 17 (file 18).
  await checkFullReset(bootDatabase, sql, thin, MIGRATIONS.findIndex((file) => file.endsWith("_full_reset.sql")));
  // Up to 3 accounts per browser, freed when an account is deleted and by a device lift (file 20).
  await checkDeviceAccounts(bootDatabase, sql);
  await checkDeviceAccountsUpgrade(bootDatabase, sql, MIGRATIONS.findIndex((file) => file.endsWith("_device_accounts.sql")));
  // The Before User Created hook for Google sign ups (file 21).
  await checkGoogleHook(bootDatabase, sql);

  // What each account pays: subscriptions, payments and the operator's reads, on a database of their own.
  await checkBilling(bootDatabase, sql);

  const failed = failureCount();
  console.log(`${passCount()} checks passed, ${failed} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`FAIL ${error.stack ?? error.message}`);
  process.exitCode = 1;
});
