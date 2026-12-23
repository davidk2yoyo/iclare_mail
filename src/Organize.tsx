import { useState } from "react";
import { Plus, Folder, Tag } from "lucide-react";
import { collection, organize } from "./collections";
import type { Local } from "./provider";
import type { Mail, Folder as Destination } from "./core";
export function Organize({
  local,
  message,
  t,
  tr,
  save,
}: {
  local: Local;
  message: Mail;
  t: (s: string) => string;
  tr: (en: string, es: string) => string;
  save: (value: Local) => void;
}) {
  const [choices, set] = useState(local.collections ?? []);
  const [folder, move] = useState(message.folder);
  const [tags, change] = useState(message.tags ?? []);
  const [kind, create] = useState<"folder" | "tag">();
  const [name, enter] = useState("");
  const [error, report] = useState(false);
  const account = message.account;
  const available = choices.filter((c) => c.account === account);
  const data = { ...local, collections: choices };
  function add() {
    try {
      const c = collection(data, account, kind!, name);
      set([...choices, c]);
      if (kind === "folder") move(c.id as Destination);
      else change([...tags, c.id]);
      create(undefined);
      enter("");
      report(false);
    } catch {
      report(true);
    }
  }
  const New = ({ type }: { type: "folder" | "tag" }) => (
    <button
      className="link"
      onClick={() => {
        enter("");
        create(type);
        report(false);
      }}
    >
      <Plus />
      {type === "folder"
        ? tr("New folder", "Nueva carpeta")
        : tr("New label", "Nueva etiqueta")}
    </button>
  );
  return (
    <div className="organize">
      <p>
        {local.accounts.find((a) => a.id === account)?.address} ·{" "}
        {message.subject}
      </p>
      {!["sent", "drafts", "trash"].includes(message.folder) && (
        <>
          <label>
            <Folder />
            {tr("Move to", "Mover a")}
            <select
              value={folder}
              onChange={(e) => move(e.target.value as Destination)}
            >
              <option value="inbox">{t("inbox")}</option>
              <option value="archive">{t("archive")}</option>
              {available
                .filter((c) => c.id.startsWith("folder:"))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <New type="folder" />
        </>
      )}
      <h3>
        <Tag />
        {tr("My labels", "Mis etiquetas")}
      </h3>
      {available
        .filter((c) => c.id.startsWith("tag:"))
        .map((c) => (
          <label key={c.id}>
            {c.name}
            <input
              type="checkbox"
              checked={tags.includes(c.id)}
              onChange={(e) =>
                change(
                  e.target.checked
                    ? [...tags, c.id]
                    : tags.filter((k) => k !== c.id),
                )
              }
            />
          </label>
        ))}
      <New type="tag" />
      {kind && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            autoFocus
            aria-label={tr("Name", "Nombre")}
            placeholder={
              kind === "folder"
                ? tr("Folder name", "Nombre de la carpeta")
                : tr("Label name", "Nombre de la etiqueta")
            }
            maxLength={40}
            value={name}
            onChange={(e) => {
              enter(e.target.value);
              report(false);
            }}
          />
          <button className="link" type="submit" disabled={!name.trim()}>
            {t("add")}
          </button>
          <button
            className="link"
            type="button"
            onClick={() => {
              create(undefined);
              report(false);
              enter("");
            }}
          >
            {t("cancel")}
          </button>
          {error && (
            <p role="alert">
              {tr("Choose a unique name.", "Elige un nombre que no se repita.")}
            </p>
          )}
        </form>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={
            !!kind ||
            (choices.length === (local.collections ?? []).length &&
              folder === message.folder &&
              tags.join() === (message.tags ?? []).join())
          }
          onClick={() => save(organize(data, message, folder, tags))}
        >
          {t("saveChanges")}
        </button>
      </div>
    </div>
  );
}
