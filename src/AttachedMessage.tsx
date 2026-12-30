// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { MailOpen } from "lucide-react";
import { Panel } from "./FolderPicker";
import { MailLayout, type MailNode } from "./MailLayout";
import type { Tr } from "./AiSession";
import { mailText } from "./mail-text";

export type AttachedMessage = {
  subject: string;
  from: string;
  to: string[];
  date: number | null;
  tree?: MailNode[];
  blocked?: boolean;
  text: string;
  attachments: number;
};

export function MessagePreview({
  value,
  close,
  tr: t,
  date,
}: {
  value: AttachedMessage;
  close: () => void;
  tr: Tr;
  date: (n: number | null, long?: boolean) => string;
}) {
  const [plain, showPlain] = useState(false);
  return (
    <Panel
      title={t("Attached email", "Correo adjunto")}
      cls="emlPreview"
      close={close}
    >
      <div className="emlContent">
        <div className="emlHeader">
          <MailOpen size={22} />
          <div>
            <h2 dir="auto">{value.subject || t("No subject", "Sin asunto")}</h2>
            <bdi>
              {value.from || t("Unknown sender", "Remitente desconocido")}
            </bdi>
            {value.to.length > 0 && (
              <div>
                {t("To", "Para")} · {value.to.join(", ")}
              </div>
            )}
            {value.date !== null && <time>{date(value.date, true)}</time>}
          </div>
        </div>
        <div className="emlTools">
          {t("Protected view", "Vista protegida")}
          {!!value.tree?.length && (
            <button onClick={() => showPlain(!plain)}>
              {plain
                ? t("View formatting", "Ver formato")
                : t("Plain text", "Texto simple")}
            </button>
          )}
        </div>
        {!plain && value.tree?.length ? (
          <MailLayout tree={value.tree} blocked={value.blocked} tr={t} />
        ) : (
          <div className="liveBody" dir="auto">
            {mailText(value.text, t) ||
              t("No message text", "Sin texto en el mensaje")}
          </div>
        )}
        {value.attachments > 0 && (
          <small>
            {t(
              "Attachments inside this email are not opened",
              "Adjuntos internos sin abrir",
            )}{" "}
            · {value.attachments}
          </small>
        )}
      </div>
    </Panel>
  );
}
