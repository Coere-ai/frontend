// Checks of migration 20261215000000_google_avatar: profiles.avatar_url
// holds only Google's picture host, a person reads their own, and no
// signed in person may write it. Runs on the database the main run built.

import { as, check, equal, one, refused } from "./harness.mjs";

const ID = "00000000-0000-4000-8000-0000000019a1";
const PICTURE = "https://lh3.googleusercontent.com/a/maya=s96-c";

export async function checkGoogleAvatar(db) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, 'maya.collins@example.com', '{}', now()) on conflict do nothing`, [ID]);
  await db.query("update public.profiles set avatar_url = $2 where id = $1", [ID, PICTURE]);
  equal("a Google picture is kept", await one(db, "avatar", "select avatar_url from public.profiles where id = $1", [ID]), PICTURE);
  await refused(db, "a picture from another host is refused", `update public.profiles set avatar_url = 'https://evil.example/a.png' where id = '${ID}'`, /profiles_avatar_sane/);
  await as(db, "authenticated", ID, async () => {
    equal("a person reads their own picture", await one(db, "own avatar", "select avatar_url from public.profiles where id = $1", [ID]), PICTURE);
    await refused(db, "a person may not set their picture", `update public.profiles set avatar_url = null where id = '${ID}'`, /permission denied/);
  });
  await db.query("delete from auth.users where id = $1", [ID]);
  check("the avatar check leaves no account behind", (await db.query("select 1 from public.profiles where id = $1", [ID])).rows.length === 0);
}
