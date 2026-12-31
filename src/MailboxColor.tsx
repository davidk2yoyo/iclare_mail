import { useState, useRef } from "react";
import type { Tr } from "./AiSession";
import "./mailbox-color.css";

const palette = [
  "#3478ed",
  "#0caa93",
  "#9258db",
  "#e8813f",
  "#d34578",
  "#357b5e",
];

export function useMailboxColors() {
  const [changes, set] = useState<Record<string, string>>({});
  const [temporary, warn] = useState(false);
  const cache = useRef(new Map<string, string | null>());
  function color(id: string, index: number) {
    if (changes[id]) return changes[id];
    if (!cache.current.has(id))
      cache.current.set(id, localStorage.getItem("mail.color." + id));
    const saved = cache.current.get(id);
    return saved && /^#[0-9a-f]{6}$/i.test(saved)
      ? saved
      : palette[index % palette.length];
  }
  function change(id: string, value: string) {
    set((previous) => ({ ...previous, [id]: value }));
    try {
      localStorage.setItem("mail.color." + id, value);
      warn(false);
    } catch {
      warn(true);
    }
  }
  return { color, change, temporary };
}

export function MailboxColor({
  value,
  address,
  onChange,
  tr,
}: {
  value: string;
  address: string;
  onChange: (hex: string) => void;
  tr: Tr;
}) {
  const label = tr("Inbox color for ", "Color de bandeja de ") + address;
  return (
    <>
      <label className="inboxPaint" title={label}>
        <i style={{ backgroundColor: value }} aria-hidden="true" />
        Color
        <input
          type="color"
          aria-label={label}
          value={value}
          onInput={(event) => onChange(event.currentTarget.value)}
        />
      </label>
      <div
        className="accountSwatches"
        role="group"
        aria-label={tr("Account colors", "Colores de cuenta")}
      >
        {palette.map((hex, i) => {
          const name = tr(
            ["Ocean", "Lagoon", "Violet", "Sunset", "Rose", "Forest"][i],
            ["Océano", "Laguna", "Violeta", "Atardecer", "Rosa", "Bosque"][i],
          );
          return (
            <button
              type="button"
              key={hex}
              title={name}
              aria-label={name}
              aria-pressed={hex === value}
              style={{ "--hue": hex } as React.CSSProperties}
              onClick={() => onChange(hex)}
            />
          );
        })}
      </div>
    </>
  );
}

const appearances = ["soft", "plain", "gradient"] as const;
type Appearance = (typeof appearances)[number];
export function mailboxAppearance(id: string): Appearance {
  const saved = localStorage.getItem("mail.appearance." + id);
  return appearances.find((item) => item === saved) ?? "soft";
}

export function AppearancePicker({
  id,
  color,
  tr,
}: {
  id: string;
  color: string;
  tr: Tr;
}) {
  const [look, select] = useState(() => mailboxAppearance(id));
  const [problem, report] = useState(false);
  const names = {
    soft: tr("Soft tint", "Tinte suave"),
    plain: tr("Neutral", "Neutro"),
    gradient: tr("Gradient", "Degradado"),
  };
  return (
    <div
      className="accountLooks"
      role="group"
      aria-label={tr("Account theme", "Tema de la cuenta")}
    >
      {appearances.map((style) => (
        <button
          key={style}
          type="button"
          className="accountLook"
          data-look={style}
          aria-pressed={look === style}
          onClick={() => {
            try {
              localStorage.setItem("mail.appearance." + id, style);
              select(style);
              report(false);
            } catch {
              report(true);
            }
          }}
          style={{ "--mailbox": color } as React.CSSProperties}
        >
          <span aria-hidden />
          {names[style]}
        </button>
      ))}
      {problem && (
        <p role="alert">
          {tr(
            "Appearance could not be saved.",
            "No se pudo guardar la apariencia.",
          )}
        </p>
      )}
    </div>
  );
}
