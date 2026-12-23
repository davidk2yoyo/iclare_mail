import type { Box, Mail } from "./core.ts";
import type { Local } from "./provider.ts";

export type Identity = {
  id: string;
  name: string;
  address: string;
  color: string;
  logo: string;
  signature: string;
};
export const colors = [
  "#3175fa",
  "#8b5cf6",
  "#059d90",
  "#eb577f",
  "#e68c2f",
  "#64748b",
];
export const identities: Identity[] = [
  {
    id: "all",
    name: "",
    address: "",
    color: colors[0],
    logo: "",
    signature: "",
  },
  {
    id: "personal",
    name: "Alex Morgan",
    address: "alex@example.test",
    color: colors[0],
    logo: "",
    signature: "Alex Morgan",
  },
  {
    id: "studio",
    name: "Studio North",
    address: "alex@studio.test",
    color: colors[1],
    logo: "",
    signature: "Alex Morgan\nStudio North",
  },
  {
    id: "sales",
    name: "Sales",
    address: "sales@nova.test",
    color: colors[2],
    logo: "",
    signature: "Alex Morgan\nNova",
  },
];
export function extraMail(now = Date.now()): Mail[] {
  const records = [
    [
      "studio",
      "Clara Stone",
      "Visual identity · final review",
      "Can you confirm the new color palette? I’ve gathered feedback from the brand team below.",
      "work",
    ],
    [
      "sales",
      "Oliver Reed",
      "Partnership proposal",
      "We are ready for a pilot. Can we arrange a walkthrough for the team on Friday?",
      "follow",
    ],
    [
      "studio",
      "Noah Kim",
      "Website launch",
      "The new home page is ready for review. Are we good to publish next week?",
      "follow",
    ],
    [
      "sales",
      "Nova Billing",
      "Invoice #372",
      "The June balance of $840 is unpaid. Please review the invoice before Thursday.",
      "finance",
    ],
    [
      "studio",
      "Ana Costa",
      "Photography brief",
      "The next shoot is booked. Please send your image shortlist by tomorrow.",
      "work",
    ],
    [
      "sales",
      "Eva Green",
      "Quarterly targets",
      "Here are the revised sales targets for the next quarter.",
      "work",
    ],
  ];
  return records.map(([account, from, subject, body, label], i) => ({
    account,
    id: account + "-" + i,
    from,
    subject,
    body,
    label,
    unread: i < 4,
    star: i < 2,
    date: now - (20 + 75 * i) * 60000,
    folder: "inbox",
    version: 0,
    ...(i === 0
      ? {
          history: [
            {
              name: "Alex Morgan",
              text: "Let’s test the violet option on the landing page.",
            },
            {
              name: "Clara Stone",
              text: "The design team preferred violet. We also checked the contrast on dark backgrounds.",
            },
          ],
        }
      : {}),
  }));
}
export function upgrade(data: Local): Local {
  if (data.accounts) return data;
  const own = <T>(m: T) => ({ ...m, account: "personal" });
  return {
    ...data,
    accounts: identities,
    active: "all",
    rules: [],
    box: {
      mail: [...data.box.mail.map(own), ...extraMail()].sort(
        (a, b) => b.date - a.date,
      ),
      log: data.box.log.map((e) => ({
        ...e,
        before: e.before.map(own),
        targets: e.targets.map((t) => ({ ...t, account: "personal" })),
      })),
    },
  };
}
export function view(box: Box, scope: string): Box {
  if (scope === "all") return box;
  return {
    mail: box.mail.filter((m) => m.account === scope),
    log: box.log.filter((e) => e.targets.every((t) => t.account === scope)),
  };
}
export function validateIdentity(a: Identity, accounts: Identity[]) {
  if (!/^#[0-9a-f]{6}$/i.test(a.color)) return false;
  if (a.id === "all") return true;
  return (
    !!a.name.trim() &&
    /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(a.address) &&
    !accounts.some(
      (b) =>
        a.id !== b.id && b.address.toLowerCase() === a.address.toLowerCase(),
    )
  );
}
export function addIdentity(local: Local, identity: Identity): Local {
  if (!validateIdentity(identity, local.accounts))
    throw Error("Invalid identity");
  const existing = local.accounts.some((a) => a.id === identity.id);
  if (existing)
    return {
      ...local,
      accounts: local.accounts.map((a) =>
        a.id === identity.id ? identity : a,
      ),
    };
  const welcome: Mail = {
    account: identity.id,
    id: crypto.randomUUID(),
    from: "iClare Mail",
    subject: "Welcome to iClare Mail",
    body: "This is a demo mailbox. Try saving a draft or adding a private note. No messages will be sent.",
    version: 0,
    date: Date.now(),
    folder: "inbox",
    label: "work",
    unread: true,
    star: false,
  };
  return {
    ...local,
    active: identity.id,
    accounts: [...local.accounts, identity],
    box: { ...local.box, mail: [welcome, ...local.box.mail] },
  };
}
