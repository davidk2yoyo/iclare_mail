// SPDX-License-Identifier: Apache-2.0
// One desktop window, one lifetime. Only client-visible settings, contacts and recent headers.
// No localStorage, message bodies, credentials, attachments or approvals.
import type { Account, Status } from "./MailConnections";
import type { Inbox } from "./LiveMail";
import type { Profile } from "./ai-contract";
import type { Folder, FolderPage } from "./mail-tools";
import type { CopyState } from "./MailCopy";
import type { Contact } from "./contacts";
import type { Saved } from "./MyReplies";
import type { FilterRegistry } from "./MailFilters";

type Settings = {
  contacts: Contact[];
  replies: Saved;
  filters: FilterRegistry;
};

export function desktopMemory() {
  let status: Status | undefined;
  let inbox: Inbox | undefined;
  let copy: CopyState | undefined;
  let generation = 0;
  let lastStatus = 0,
    lastInbox = 0;
  const settings = new Map<string, Partial<Settings>>();
  const savedAt = new Map<string, Partial<Record<keyof Settings, number>>>();
  const profiles = new Map<string, Profile>();
  const trees = new Map<string, Folder[]>();
  const pages = new Map<string, FolderPage>();
  const active = (id: string) => status?.accounts.some((a) => a.id === id);
  function forget(id: string) {
    trees.delete(id);
    settings.delete(id);
    savedAt.delete(id);
    profiles.delete(id);
    for (const [key, page] of pages) if (page.id === id) pages.delete(key);
    if (inbox) {
      const { [id]: _, ...windows } = inbox.windows;
      inbox = { ...inbox, windows };
    }
    copy = undefined;
    generation++;
  }
  function current() {
    if (!status) return;
    const expired = status.accounts.filter(
      (a) =>
        a.until !== undefined &&
        !(Number.isFinite(a.until) && a.until > Date.now()),
    );
    if (expired.length) {
      for (const a of expired) forget(a.id);
      const accounts = status.accounts.filter((a) => !expired.includes(a));
      status = { ...status, accounts };
      if (inbox) inbox = { ...inbox, accounts };
    }
    return status;
  }
  return {
    current,
    get generation() {
      return generation;
    },
    inbox() {
      current();
      return inbox;
    },
    // A late read must never restore a disconnected mailbox or overwrite a save.
    accept(
      value: Status & Partial<Inbox>,
      order: number,
      before: number,
      mutation = false,
    ) {
      if (!value.desktop || !Array.isArray(value.accounts)) return value;
      if (
        status &&
        !mutation &&
        (before !== generation ||
          (value.windows ? order < lastInbox : order < lastStatus))
      )
        return value.windows
          ? { ...status, windows: inbox?.windows ?? {} }
          : status;
      if (mutation) {
        generation++;
        if ("selected" in value && typeof value.selected === "string")
          forget(value.selected);
      }
      if (mutation || order >= lastStatus) {
        for (const old of status?.accounts ?? []) {
          const match = value.accounts.find((a) => a.id === old.id);
          if (
            !match ||
            match.remember !== old.remember ||
            match.address !== old.address ||
            match.kind !== old.kind
          )
            forget(old.id);
        }
        const {
          desktop,
          hosts,
          oauth,
          oauthOwn,
          persistent,
          rememberManual,
          canSave,
          accounts,
        } = value;
        status = {
          desktop,
          hosts,
          oauth,
          oauthOwn,
          persistent,
          rememberManual,
          canSave,
          accounts,
        };
        lastStatus = Math.max(order, lastStatus);
        if (inbox) inbox = { ...inbox, accounts };
      }
      if (value.windows && status) {
        lastInbox = order;
        const windows = Object.fromEntries(
          Object.entries(value.windows).filter(([id]) => active(id)),
        );
        inbox = { accounts: status.accounts, windows };
      }
      current();
      return value.windows
        ? { ...status, windows: inbox?.windows ?? {} }
        : { ...value, ...status };
    },
    settings(id: string) {
      return current() && settings.get(id);
    },
    saveSettings<K extends keyof Settings>(
      id: string,
      key: K,
      data: Settings[K],
      before: number,
      order: number,
    ) {
      if (!current() || generation !== before || !active(id)) return data;
      // A pending list request must not undo a later save or removal.
      const times = savedAt.get(id);
      if (order < (times?.[key] ?? 0)) return settings.get(id)?.[key] ?? data;
      savedAt.set(id, { ...times, [key]: order });
      settings.set(id, { ...settings.get(id), [key]: data });
      return data;
    },
    profile(id = "") {
      return current() && profiles.get(id);
    },
    saveProfile(p: Profile, before: number) {
      if (
        !current() ||
        generation !== before ||
        (p.mailbox && !active(p.mailbox))
      )
        return;
      profiles.set(p.mailbox ?? "", p);
    },
    clearProfiles() {
      profiles.clear();
      generation++;
    },
    copy() {
      return current() && copy;
    },
    saveCopy(value: CopyState, before: number) {
      if (current() && before === generation && value.available) copy = value;
    },
    tree(id: string) {
      return current() && trees.get(id);
    },
    saveTree(id: string, folders: Folder[], before: number) {
      if (before === generation && active(id)) trees.set(id, folders);
    },
    page(id: string, path: string) {
      return current() && pages.get(JSON.stringify([id, path]));
    },
    savePage(page: FolderPage, before: number) {
      if (
        before !== generation ||
        !active(page.id) ||
        page.older ||
        Object.keys(page.filters).length
      )
        return;
      const key = JSON.stringify([page.id, page.folder]);
      pages.delete(key);
      pages.set(key, { ...page, local: true });
      if (pages.size > 8) pages.delete(pages.keys().next().value!);
    },
    clearCopy() {
      pages.clear();
      trees.clear();
      copy = undefined;
      generation++;
    },
    invalidateFolders(id: string, structural: boolean) {
      for (const [key, page] of pages) if (page.id === id) pages.delete(key);
      if (structural) trees.delete(id);
    },
  };
}

export const memory = desktopMemory();
export function preferred(
  accounts: Account[],
  selected = localStorage.getItem("mail.active"),
) {
  return accounts.find((a) => a.id === selected) ?? accounts[0];
}
export const readers = () =>
  memory.current()?.accounts.filter((a) => a.kind !== "smtp");
