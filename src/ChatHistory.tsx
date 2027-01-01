// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { Pencil, Pin, PinOff, Search, Trash2 } from "lucide-react";
import type { Tr } from "./AiSession";
import { IconButton } from "./ui";

export type Past = {
  key: string;
  title: string;
  at: number;
  pinned?: boolean;
  rev?: number;
};
const step = 40;

/** Every saved conversation: find, open, name, pin and delete. */
export function ChatHistory({
  tr: t,
  items,
  current,
  note,
  disabled,
  search,
  open,
  rename,
  pin,
  remove,
}: {
  tr: Tr;
  items: Past[];
  current: string;
  note: string;
  disabled: boolean;
  /** Looks inside the saved text. Absent when nothing is saved. */
  search?: (query: string) => Promise<{ key: string; text?: string }[]>;
  open: (key: string) => void;
  rename: (key: string, title: string) => void;
  pin: (key: string, on: boolean) => void;
  remove: (key: string) => void;
}) {
  const [query, ask] = useState("");
  const [found, show] = useState<{ query: string; all: Map<string, string> }>();
  const [shown, more] = useState(step);
  const [naming, name] = useState<{ key: string; title: string }>();
  const wanted = query.trim();
  useEffect(() => {
    more(step);
    if (!wanted || !search) return;
    let live = true;
    const wait = setTimeout(
      () =>
        void search(wanted)
          .then((all) => {
            if (live)
              show({
                query: wanted,
                all: new Map(all.map((f) => [f.key, f.text ?? ""])),
              });
          })
          .catch(() => {}),
      200,
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [wanted]);
  const plain = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // Titles answer at once. What is inside the text arrives a moment later.
  const inside = found?.query === wanted ? found.all : undefined;
  const list = items
    .filter(
      (c) =>
        !wanted || plain(c.title).includes(plain(wanted)) || inside?.has(c.key),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at);
  const day = (at: number) => {
    const date = new Date(at);
    const same = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(t("en", "es"), {
      day: "numeric",
      month: "short",
      ...(same ? {} : { year: "numeric" }),
    });
  };
  return (
    <div className="pastTalks">
      <label className="pastSearch">
        <Search size={15} aria-hidden />
        <input
          type="search"
          aria-label={t("Search conversations", "Buscar conversaciones")}
          placeholder={t("Search conversations", "Buscar conversaciones")}
          maxLength={200}
          value={query}
          onChange={(e) => ask(e.target.value)}
        />
      </label>
      <small>{note}</small>
      {list.slice(0, shown).map((c) => (
        <div key={c.key} data-pinned={c.pinned || undefined}>
          {naming?.key === c.key ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (naming.title.trim()) rename(c.key, naming.title.trim());
                name(undefined);
              }}
            >
              <input
                autoFocus
                aria-label={t("Conversation name", "Nombre de la conversación")}
                maxLength={80}
                value={naming.title}
                onChange={(e) => name({ key: c.key, title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.preventDefault();
                  e.stopPropagation();
                  name(undefined);
                }}
              />
              <button type="submit">{t("Save", "Guardar")}</button>
            </form>
          ) : (
            <>
              <button
                disabled={disabled}
                aria-current={c.key === current || undefined}
                onClick={() => open(c.key)}
              >
                <span>{c.title || t("New", "Nueva")}</span>
                <small>{inside?.get(c.key) || day(c.at)}</small>
              </button>
              <IconButton
                label={
                  (c.pinned ? t("Unpin ", "Soltar ") : t("Pin ", "Fijar ")) +
                  c.title
                }
                disabled={disabled}
                onClick={() => pin(c.key, !c.pinned)}
              >
                {c.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              </IconButton>
              <IconButton
                label={t("Rename ", "Cambiar nombre de ") + c.title}
                disabled={disabled}
                onClick={() => name({ key: c.key, title: c.title })}
              >
                <Pencil size={14} />
              </IconButton>
              <IconButton
                label={
                  t("Delete conversation ", "Eliminar conversación ") + c.title
                }
                disabled={disabled}
                onClick={() => {
                  if (
                    confirm(
                      t(
                        "Delete this conversation from this device?",
                        "¿Eliminar esta conversación de este equipo?",
                      ),
                    )
                  )
                    remove(c.key);
                }}
              >
                <Trash2 size={14} />
              </IconButton>
            </>
          )}
        </div>
      ))}
      {!list.length && (
        <p>
          {wanted
            ? t(
                "No conversations with those words.",
                "No hay conversaciones con esas palabras.",
              )
            : t("No conversations yet.", "Todavía no hay conversaciones.")}
        </p>
      )}
      {list.length > shown && (
        <button className="pastMore" onClick={() => more(shown + step)}>
          {t("Show more", "Ver más")} · {list.length - shown}
        </button>
      )}
    </div>
  );
}
