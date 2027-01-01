// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { MailOpen } from "lucide-react";
import { Panel } from "./FolderPicker";
import { MailFrame } from "./MailFrame";
import { PlainMail } from "./MailLinks";
import type { Tr } from "./AiSession";

export type AttachedMessage = {
  subject: string;
  from: string;
  to: string[];
  date: number | null;
  html?: string;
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
          {!!value.html && (
            <button onClick={() => showPlain(!plain)}>
              {plain
                ? t("View formatting", "Ver formato")
                : t("Plain text", "Texto simple")}
            </button>
          )}
        </div>
        {!plain && value.html ? (
          <MailFrame html={value.html} blocked={value.blocked} tr={t} />
        ) : (
          <PlainMail
            runs={[
              {
                text:
                  value.text || t("No message text", "Sin texto en el mensaje"),
              },
            ]}
            tr={t}
          />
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
