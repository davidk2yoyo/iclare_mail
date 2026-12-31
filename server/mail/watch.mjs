// SPDX-License-Identifier: Apache-2.0
/**
 * One wait for every account. The window has few connections to this service, so
 * a wait for each account would leave none to open a message.
 * It ends with the first account that has news, or when all of them are done.
 */
export async function watchAny(ids, listen, outer) {
  const stop = new AbortController();
  const signal = outer ? AbortSignal.any([outer, stop.signal]) : stop.signal;
  let available = false,
    failed = 0;
  try {
    return await new Promise((resolve, reject) => {
      let left = ids.length;
      const end = () => {
        if (--left) return;
        if (failed === ids.length && failed) reject(Error("connection"));
        else resolve({ available });
      };
      if (!left) return resolve({ available });
      for (const id of ids)
        listen(id, signal).then(
          (r) => {
            if (r.available) available = true;
            if (r.changed) resolve({ available: true, changed: id });
            end();
          },
          () => {
            failed++;
            end();
          },
        );
    });
  } finally {
    // The other accounts stop listening. The window asks again in a moment.
    stop.abort();
  }
}
