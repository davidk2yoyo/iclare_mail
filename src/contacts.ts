// SPDX-License-Identifier: Apache-2.0
export type Contact = {
  address: string;
  name: string;
  company: string;
  phone: string;
  group: string;
  favorite: boolean;
};
export function blankContact(address = ""): Contact {
  return {
    address,
    name: "",
    company: "",
    phone: "",
    group: "",
    favorite: false,
  };
}

const fields = {
  FN: "name",
  ORG: "company",
  TEL: "phone",
  EMAIL: "address",
  CATEGORIES: "group",
} as const;
export function readContacts(text: string): Contact[] {
  const cards: Contact[] = [];
  let current: Contact | undefined;
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (/^BEGIN:VCARD$/i.test(line)) current = blankContact();
    else if (current && /^END:VCARD$/i.test(line)) {
      if (current.address) cards.push(current);
      current = undefined;
    } else if (current) {
      const split = line.indexOf(":");
      if (split < 0) continue;
      const prop = line.slice(0, split).split(";")[0].toUpperCase();
      const key = fields[prop as keyof typeof fields];
      if (!key || current[key]) continue;
      current[key] = line
        .slice(split + 1)
        .replace(/\\([,;\\])/g, "$1")
        .replace(/\\n/gi, " ")
        .trim()
        .slice(0, key === "address" ? 254 : 120);
    }
  }
  return cards;
}

export function writeContacts(contacts: Contact[]) {
  const escape = (s: string) =>
    s.replace(/[\\,;]/g, "\\$&").replace(/\r?\n/g, "\\n");
  return (
    contacts
      .map((contact) =>
        [
          "BEGIN:VCARD",
          "VERSION:3.0",
          "N:;" + escape(contact.name || contact.address) + ";;;",
          ...Object.entries(fields)
            .filter(([, key]) => contact[key] || key === "name")
            .map(
              ([field, key]) =>
                field +
                ":" +
                escape(
                  key === "name"
                    ? contact.name || contact.address
                    : contact[key],
                ),
            ),
          "END:VCARD",
        ].join("\r\n"),
      )
      .join("\r\n") + "\r\n"
  );
}
