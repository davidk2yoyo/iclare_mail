// SPDX-License-Identifier: Apache-2.0
// What the calendar is made of. The screen, Clara, the automations and the
// connected calendars all speak in these terms.

/** Where an event comes from: the mail it was read in. */
export type Source = {
  account: string;
  folder: string;
  epoch: string;
  message: string;
  subject: string;
  sender: string;
};
export type Answer = "yes" | "no" | "maybe" | "waiting";
export type Person = { address: string; name?: string; answer?: Answer };
export type Repeat = {
  every: "day" | "week" | "month" | "year";
  /** Every two weeks is 2. */
  step: number;
  /** Weekly only. Sunday is 0. */
  days?: number[];
  /** Last local day, YYYY-MM-DD, included. */
  until?: string;
};
export type Kind = "event" | "reminder" | "due";
/**
 * Days are local, YYYY-MM-DD. An all-day event ends on its last day, included.
 * With a time, start and end are moments in milliseconds.
 */
export type Time =
  | { allDay: true; from: string; to: string }
  | { allDay: false; start: number; end: number; zone: string };
export type Draft = {
  title: string;
  kind: Kind;
  time: Time;
  place?: string;
  note?: string;
  /** Page of the video call. */
  link?: string;
  repeat?: Repeat;
  /** Minutes before the start. */
  alerts: number[];
  people?: Person[];
  calendar: string;
  source?: Source;
};
export type Entry = Draft & {
  id: string;
  /** One of the times it happens. The same as id when it does not repeat. */
  key: string;
  /** An invitation not answered yet is waiting. */
  state: "sure" | "waiting" | "cancelled";
  organizer?: Person;
  /** The address of mine that was invited. */
  me?: string;
  /** My own answer to an invitation. */
  answer?: Answer;
  /** Reminders and due dates can be completed. */
  done?: boolean;
  /** Repeats with a rule that only its own calendar can change. */
  fixed?: boolean;
  readOnly?: boolean;
  /** Happens at the same time as another one. */
  clash?: boolean;
};
export type Calendar = {
  id: string;
  name: string;
  /** One of the fixed colours, which have light and dark versions. */
  color: Color;
  from: "here" | "link" | "google" | "microsoft";
  account?: string;
  shown: boolean;
  readOnly: boolean;
  /** When it was last read, and the reason if that failed. */
  at?: number;
  error?: string;
};
export const colors = [
  "blue",
  "green",
  "orange",
  "purple",
  "red",
  "teal",
  "pink",
  "gray",
] as const;
export type Color = (typeof colors)[number];
export type View = "day" | "week" | "month" | "list";
