// SPDX-License-Identifier: Apache-2.0
// Reuse one signed-in IMAP connection for a few seconds so opening folders does
// not repeat DNS, TLS and login on every click. An operation is never replayed.
export function connectionPool(idle = 20000, size = 2) {
  const free = new Map();
  function close(item) {
    clearTimeout(item.timer);
    item.client.close();
  }
  async function alive(item) {
    if (!item.client.usable) return false;
    let timer;
    try {
      await Promise.race([
        item.client.noop(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("timeout")), 3000);
        }),
      ]);
      return item.client.usable;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  async function use(key, connect, work) {
    let client;
    while (!client && free.get(key)?.length) {
      const item = free.get(key).pop();
      clearTimeout(item.timer);
      if (await alive(item)) client = item.client;
      else close(item);
    }
    client ??= await connect();
    let value;
    try {
      value = await work(client);
    } catch (e) {
      client.close();
      throw e;
    }
    const list = free.get(key) ?? [];
    if (!client.usable || list.length >= size) client.close();
    else {
      const item = { client };
      item.timer = setTimeout(() => {
        const rest = (free.get(key) ?? []).filter((x) => x !== item);
        if (rest.length) free.set(key, rest);
        else free.delete(key);
        close(item);
      }, idle);
      item.timer.unref();
      free.set(key, [...list, item]);
    }
    return value;
  }
  return {
    use,
    drain() {
      for (const list of free.values()) list.forEach(close);
      free.clear();
    },
  };
}
