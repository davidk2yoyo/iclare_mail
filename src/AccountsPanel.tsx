import { useState } from "react";
import { Check, Layers, Palette, Plus, Upload, Trash2 } from "lucide-react";
import { colors, validateIdentity, type Identity } from "./accounts";
import type { Local } from "./provider";
import { IconButton } from "./ui";

type Props = {
  data: Local;
  t: (k: string) => string;
  select: (id: string) => void;
  save: (a: Identity) => boolean;
  customize?: boolean;
};
export function Badge({ identity: a }: { identity: Identity }) {
  return (
    <span
      className={"identity " + (a.logo ? "has-logo" : "")}
      style={{ "--badge": a.color } as React.CSSProperties}
    >
      {a.logo ? (
        <img alt="" src={a.logo} />
      ) : a.id === "all" ? (
        <Layers />
      ) : (
        a.name
          .trim()
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase() || "@"
      )}
    </span>
  );
}
async function logoData(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 2 * 1024 * 1024
  )
    throw Error("format");
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 16000000) throw Error("size");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const k = 192 / Math.max(image.width, image.height);
    const w = image.width * k,
      h = image.height * k;
    canvas
      .getContext("2d")!
      .drawImage(image, (192 - w) / 2, (192 - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}
export function AccountsPanel({ data, t, select, save, customize }: Props) {
  const [edit, set] = useState<Identity | undefined>(
    customize ? data.accounts.find((a) => a.id === data.active) : undefined,
  );
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  const title = (a: Identity) => (a.id === "all" ? t("unified") : a.name);
  const existing = data.accounts.some((a) => a.id === edit?.id);
  if (!edit)
    return (
      <div className="accounts">
        {data.accounts.map((a) => (
          <div
            key={a.id}
            className={"accountLine " + (data.active === a.id ? "chosen" : "")}
          >
            <button
              onClick={() => select(a.id)}
              aria-pressed={data.active === a.id}
            >
              <Badge identity={a} />
              <span className="grow">
                <b>{title(a)}</b>
                <span>
                  {a.address || data.accounts.length - 1 + " " + t("mailboxes")}
                </span>
              </span>
              <small>
                {
                  data.box.mail.filter(
                    (m) =>
                      m.unread &&
                      m.folder === "inbox" &&
                      (a.id === "all" || a.id === m.account),
                  ).length
                }
              </small>
              {data.active === a.id && <Check />}
            </button>
            <IconButton
              label={t("customize") + " · " + title(a)}
              onClick={() => set(a)}
            >
              <Palette />
            </IconButton>
          </div>
        ))}
        <button
          className="link"
          onClick={() =>
            set({
              name: "",
              id: crypto.randomUUID(),
              address: "",
              color: colors[data.accounts.length % colors.length],
              signature: "",
              logo: "",
            })
          }
        >
          <Plus />
          {t("addAccount")}
        </button>
        <p>{t("localOnly")}</p>
      </div>
    );
  return (
    <div className="personalize">
      <div
        className="sampleAccount"
        style={{ "--sample": edit.color } as React.CSSProperties}
      >
        <Badge identity={edit} />
        <span className="grow">
          <b>{title(edit) || t("addAccount")}</b>
          <span>{edit.address || t("demo")}</span>
        </span>
      </div>
      <div className="actions">
        <label className="upload">
          <Upload />
          {t("logo")}
          <input
            type="file"
            aria-label={t("logo")}
            disabled={busy}
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              wait(true);
              report("");
              try {
                const logo = await logoData(file);
                set((a) => a && { ...a, logo });
              } catch {
                report(t("invalidLogo"));
              } finally {
                wait(false);
              }
            }}
          />
        </label>
        {edit.logo && (
          <IconButton
            label={t("removeLogo")}
            disabled={busy}
            onClick={() => set({ ...edit, logo: "" })}
          >
            <Trash2 />
          </IconButton>
        )}
        <time>PNG, JPG, WebP · 2 MB</time>
      </div>
      {edit.id !== "all" && (
        <>
          <label>
            {t("displayName")}
            <input
              maxLength={35}
              value={edit.name}
              onChange={(e) => set({ ...edit, name: e.target.value })}
            />
          </label>
          <label>
            {t("email")}
            <input
              type="email"
              placeholder="alex@example.test"
              maxLength={90}
              value={edit.address}
              disabled={existing}
              onChange={(e) => set({ ...edit, address: e.target.value.trim() })}
            />
          </label>
          <label>
            {t("signature")}
            <textarea
              rows={2}
              maxLength={400}
              value={edit.signature}
              onChange={(e) => set({ ...edit, signature: e.target.value })}
            />
          </label>
        </>
      )}
      <b>{t("background")}</b>
      <div className="swatches">
        {colors.map((c) => (
          <button
            key={c}
            style={{ background: c }}
            aria-label={c}
            aria-pressed={edit.color === c}
            onClick={() => set({ ...edit, color: c })}
          >
            {edit.color === c && <Check />}
          </button>
        ))}
        <input
          aria-label={t("background")}
          type="color"
          value={edit.color}
          onChange={(e) => set({ ...edit, color: e.target.value })}
        />
        <time>{edit.color}</time>
      </div>
      <p>{t("localOnly")}</p>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button
          disabled={busy}
          onClick={() => {
            set(undefined);
            report("");
          }}
        >
          {t("back")}
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            const identity = {
              ...edit,
              name: edit.name.trim(),
              address: edit.address.toLowerCase(),
            };
            if (!validateIdentity(identity, data.accounts))
              report(t("invalidEmail"));
            else if (!save(identity)) report(t("quotaError"));
          }}
        >
          {existing ? t("saveChanges") : t("addAccount")}
        </button>
      </div>
    </div>
  );
}
