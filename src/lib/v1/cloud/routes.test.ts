import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CAPTURE_ROUTES, CLOUD_ROUTES, cloudRouteLines, cloudRouteOf, IMPORT_ROUTES, UPDATE_ROUTES } from "./routes";

describe("the front door's copy of the cloud route table", () => {
  // Word for word as coere-v2's packages/api/src/cloud/contract.test.ts holds cloudRouteLines().
  it("matches coere-v2's table line for line", () => {
    assert.deepEqual(cloudRouteLines(), [
      "GET /api/v1/cloud/rules none -",
      "GET /api/v1/cloud/state device cloud.app",
      "POST /api/v1/cloud/chats device cloud.chats",
      "POST /api/v1/cloud/chats/large device cloud.chats",
      "POST /api/v1/cloud/chats/large/commit device cloud.chats",
      "GET /api/v1/cloud/chats/tombstones device cloud.chats",
      "POST /api/v1/cloud/context device cloud.context",
      "POST /api/v1/cloud/context/block device cloud.context",
      "POST /api/v1/cloud/context/sent device cloud.context",
      "POST /api/v1/cloud/context/warm device cloud.context",
      "POST /api/v1/cloud/context/page device cloud.context",
      "POST /api/v1/cloud/recall device cloud.recall",
      "POST /api/v1/cloud/transfer device cloud.app",
      "POST /api/v1/cloud/app/ticket device cloud.app",
      "POST /api/v1/cloud/app/session ticket cloud.app",
      "POST /api/v1/cloud/app/call page+device cloud.app",
      "GET /api/v1/cloud/build page+device cloud.app",
      "POST /api/v1/cloud/build page+device cloud.app",
      "POST /api/v1/cloud/build/nudge page+device cloud.app",
      "POST /api/v1/cloud/build/tick tick -",
    ]);
  });

  it("finds a route by method and path, and nothing else", () => {
    assert.equal(cloudRouteOf("POST", "/api/v1/cloud/chats"), "chatsUpload");
    assert.equal(cloudRouteOf("GET", "/api/v1/cloud/build"), "buildRead");
    assert.equal(cloudRouteOf("POST", "/api/v1/cloud/build"), "buildStart");
    assert.equal(cloudRouteOf("GET", "/api/v1/cloud/chats"), null);
    assert.equal(cloudRouteOf("POST", "/api/v1/cloud/chats/"), null);
    assert.equal(cloudRouteOf("DELETE", "/api/v1/cloud/chats"), null);
  });

  it("stops only device routes for a switch or an old version, and never records of a send", () => {
    for (const id of UPDATE_ROUTES) assert.deepEqual(CLOUD_ROUTES[id].auth, ["device"], id);
    for (const id of [...CAPTURE_ROUTES, ...IMPORT_ROUTES]) assert.ok(UPDATE_ROUTES.has(id), id);
    assert.equal(IMPORT_ROUTES.has("contextSent"), false);
    assert.equal(UPDATE_ROUTES.has("state"), false);
    assert.equal(UPDATE_ROUTES.has("appTicket"), false);
  });
});
