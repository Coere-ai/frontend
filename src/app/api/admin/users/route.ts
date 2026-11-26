import { decodeCursor, readQuery, readSort, readWindow } from "@/lib/admin/activity";
import { adminRoute } from "@/lib/admin/route";
import { loadUsers } from "@/lib/admin/users";

// GET /api/admin/users?sort=chats|tokens|spend|last_active|joined&window=all|30d&q=<username>&after=<cursor>:
// one page of 50 accounts with their plan, organization, devices, spend,
// memory size and activity, the counts above the table, and sign ups by day.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("users", async () => {
    const url = new URL(req.url);
    const sort = readSort(url.searchParams.get("sort"));
    return loadUsers({
      sort,
      window: readWindow(url.searchParams.get("window")),
      query: readQuery(url.searchParams.get("q")),
      after: decodeCursor(url.searchParams.get("after"), sort),
    });
  });
}
