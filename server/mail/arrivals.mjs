// SPDX-License-Identifier: Apache-2.0
// Keep this session's activity in memory. UIDs only compare within one UIDVALIDITY.
export function mailArrivals() {
  const seen = new Map();
  let recent = [];
  return {
    capture(id, account, previous, window, detect) {
      if (account.kind !== "imap") return;
      const numbers = (w) =>
        (w?.rows ?? []).map((r) => Number(r.id)).filter(Number.isSafeInteger);
      const track = seen.get(id);
      const high =
        track?.epoch === window.epoch
          ? track.high
          : previous?.epoch === window.epoch && !previous.restored
            ? Math.max(0, ...numbers(previous))
            : undefined;
      if (detect && high !== undefined) {
        const added = window.rows.filter(
          (r) => r.unread && Number(r.id) > high,
        );
        recent = [
          ...added.map((r) => ({
            key: JSON.stringify([id, window.epoch, r.id]),
            id,
            message: r.id,
            epoch: window.epoch,
            at: Date.now(),
            subject: r.subject,
            account: account.address,
          })),
          ...recent,
        ].slice(0, 60);
      }
      seen.set(id, {
        epoch: window.epoch,
        high: Math.max(high ?? 0, ...numbers(window)),
      });
    },
    list(accounts) {
      return recent.filter((item) => accounts.has(item.id));
    },
    forget(id) {
      seen.delete(id);
      recent = recent.filter((item) => item.id !== id);
    },
  };
}
