// Fills the fake Supabase with the screenshots' made up world, in one call.

import { seedAccounts } from "./accounts.mjs";
import { seedActivity } from "./activity.mjs";
import { seedBuilds } from "./builds.mjs";
import { seedEmail } from "./email.mjs";
import { seedGrowth } from "./growth.mjs";
import { seedOrgGraph } from "./org-graph.mjs";
import { seedSecurity } from "./security.mjs";
import { MAYA } from "./people.mjs";
import { seedSite } from "./site.mjs";
import { seedUsage } from "./usage.mjs";

/**
 * Seeds everything and answers the people and organization ids the shots
 * need. `growth` adds the growth round's world (seed/growth.mjs) for the
 * Growth and Retention pictures; the growth walkthrough leaves it out.
 */
export async function seed(fake, now = Date.now(), { growth = false } = {}) {
  const world = await seedAccounts(fake.db, fake.passwords, now);
  await seedUsage(fake.db, world);
  await seedActivity(fake.db, { mayaId: world.people.find((p) => p.email === MAYA.email).id });
  await seedOrgGraph(fake.storage, world.people, world.orgId, now);
  await seedSecurity(fake.db, world.people, now);
  await seedEmail(fake.db, world.people, now);
  await seedSite(fake.db, now);
  await seedBuilds(fake.db, world.people, now);
  if (growth) await seedGrowth(fake.db, { people: world.people, now });
  await fake.db.exec("analyze");
  return world;
}
