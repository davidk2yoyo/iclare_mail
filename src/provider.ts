import { identities, extraMail, type Identity } from "./accounts.ts";
import type { Rule } from "./rules.ts";
import type { Mail, Box } from "./core.ts";
const sample = [
  [
    "Maya Chen",
    "Q3 product roadmap review",
    "work",
    "I’ve updated the roadmap with the launch milestones we discussed. Can you review the onboarding timeline before our planning call on Thursday?",
  ],
  [
    "James Wilson",
    "Updated proposal for Acme",
    "follow",
    "The revised proposal is ready. I included both pricing options and the support package. Could you confirm which one to send to the client?",
  ],
  [
    "Sofia Rivera",
    "Design handoff is ready",
    "work",
    "The final screens are ready for engineering. I added notes on the mobile transitions and the empty state. Let’s walk through them tomorrow.",
  ],
  [
    "Daniel Park",
    "Invoice #1042 · Studio North",
    "finance",
    "The June design invoice for $2,460 is still unpaid. Please confirm the payment date so I can update our records.",
  ],
  [
    "Lena Brooks",
    "Following up on our meeting",
    "follow",
    "Are you free next Tuesday at 10 to go through the partner launch? I can also do Wednesday afternoon.",
  ],
  [
    "Studio Weekly",
    "The week in design",
    "news",
    "Five new typefaces, a conversation with a printmaker, and our favorite projects from the spring exhibition.",
  ],
  [
    "Field Notes",
    "The Sunday edition",
    "news",
    "This week we’re exploring small studios in Lisbon and the makers behind them.",
  ],
  [
    "Arlo Finance",
    "Invoice #824 is due Friday",
    "finance",
    "Your monthly hosting invoice for $89 is unpaid. Please review the statement before Friday.",
  ],
  [
    "Product Digest",
    "Better product interviews",
    "news",
    "Inside this issue we share three ways to learn more from customer conversations.",
  ],
  [
    "Evan Taylor",
    "Workshop agenda",
    "work",
    "I booked the meeting room for our workshop. See you there at nine!",
  ],
  [
    "Amelia Reid",
    "Re: Project kickoff",
    "work",
    "Thanks for the overview. I’ll share a timeline by Friday.",
  ],
  [
    "Jordan Lee",
    "Offsite plans",
    "work",
    "Can you send the final headcount for the retreat?",
  ],
  [
    "Studio Weekly",
    "Last month in design",
    "news",
    "Our latest collection of independent publications.",
  ],
];
export interface Provider {
  capabilities: { send: boolean; delta: boolean };
  changes(cursor: number, limit: number): { items: Mail[]; next: number };
  attachment(id: string): Promise<Blob>;
}
export class MockProvider implements Provider {
  capabilities = { send: false, delta: true };
  changes(cursor = 0, limit = 20) {
    const items = sample
      .slice(cursor, cursor + limit)
      .map(([from, subject, label, body], j): Mail => {
        const i = cursor + j;
        return {
          id: String(i),
          account: "personal",
          from,
          subject,
          body,
          label,
          date: Date.now() - (9 + i * 43 + i * i * 5) * 60000,
          folder:
            i === 12
              ? "archive"
              : i === 11
                ? "sent"
                : i === 10
                  ? "drafts"
                  : "inbox",
          unread: i < 6,
          star: i < 4,
          version: 0,
        };
      });
    return { items, next: cursor + items.length };
  }
  async attachment(id: string) {
    if (id !== "3") throw Error("missing");
    return new Blob(["Studio North · Demo invoice #1042 · $2460"], {
      type: "text/plain",
    });
  }
}
export const provider = new MockProvider();
export function seed(): Box {
  return { mail: provider.changes().items, log: [] };
}
export type Local = {
  collections?: import("./collections.ts").Collection[];
  cursors?: Record<string, number>;
  accounts: Identity[];
  active: string;
  rules: Rule[];
  box: Box;
  notes: Record<string, string[]>;
  mode: number;
  days: number;
  quota: number;
};
export function initial(): Local {
  return {
    accounts: identities,
    active: "all",
    rules: [],
    box: {
      ...seed(),
      mail: [...seed().mail, ...extraMail()].sort((a, b) => b.date - a.date),
    },
    notes: {},
    mode: 0,
    days: 30,
    quota: 5,
  };
}
export function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("iclare-demo", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("demo");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export function cache(
  db: IDBDatabase,
  value?: Local | null,
): Promise<Local | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "demo",
      value === undefined ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("demo");
    const req =
      value === undefined
        ? store.get(1)
        : value === null
          ? store.clear()
          : store.put(value, 1);
    tx.oncomplete = () => resolve(value === undefined ? req.result : undefined);
    tx.onabort = () => reject(tx.error);
  });
}
