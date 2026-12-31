// SPDX-License-Identifier: Apache-2.0
// What this window already received. A screen starts from it and then checks
// again, so going back never shows an empty page. It is gone when the window closes.
import type { Content } from "./LiveReader";
const kept = new Map<string, unknown>();
const letters = new Map<string, Content>();
export const last = <T>(name: string) => kept.get(name) as T | undefined;
export function keep<T>(name: string, value: T) {
  if (value === undefined) kept.delete(name);
  else kept.set(name, value);
  return value;
}
/** The same number can exist in two folders, so the place includes the folder. */
export const place = (
  account: string,
  folder: string,
  epoch: string,
  id: string,
) => [account, folder, epoch, id].join("\n");
export function letter(where: string) {
  const found = letters.get(where);
  if (found) {
    letters.delete(where);
    letters.set(where, found);
  }
  return found;
}
export function keepLetter(where: string, content: Content) {
  letters.delete(where);
  letters.set(where, content);
  if (letters.size > 80) letters.delete(letters.keys().next().value!);
}
/** After trusting a sender, or when the account leaves this computer. */
export function forgetLetters(account: string) {
  for (const where of letters.keys())
    if (where.startsWith(account + "\n")) letters.delete(where);
}
export function forgetAccount(account: string) {
  forgetLetters(account);
  kept.clear();
  shown.clear();
}
// Pictures already shown, so going back to a message does not ask for them again.
const shown = new Map<string, string[]>();
export const picturesOf = (key: string) => shown.get(key);
export function keepPictures(key: string, list: string[]) {
  shown.delete(key);
  shown.set(key, list);
  const weight = (l: string[]) => l.reduce((n, s) => n + s.length, 0);
  let total = 0;
  for (const l of shown.values()) total += weight(l);
  for (const [old, l] of shown) {
    if (total < 60e6 || old === key) break;
    shown.delete(old);
    total -= weight(l);
  }
}
