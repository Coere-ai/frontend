// A relay between Chrome and the site's https proxy for the thin v4
// walkthrough: Chrome maps www.coere.ai here, and each connection is piped
// on as raw bytes. While shut, it cuts every open connection and refuses
// new ones, as a dropped network does for that host, so the walkthrough
// can show Coere offline and back online on the same address.

import { connect, createServer } from "node:net";

export async function startGate(targetPort) {
  let open = true;
  const sockets = new Set();
  const server = createServer((client) => {
    if (!open) {
      client.destroy();
      return;
    }
    const up = connect(targetPort, "127.0.0.1");
    for (const s of [client, up]) {
      sockets.add(s);
      s.on("close", () => sockets.delete(s));
      s.on("error", () => undefined);
    }
    client.pipe(up);
    up.pipe(client);
    client.on("close", () => up.destroy());
    up.on("close", () => client.destroy());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    shut: () => {
      open = false;
      for (const s of sockets) s.destroy();
    },
    reopen: () => {
      open = true;
    },
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
