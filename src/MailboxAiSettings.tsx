// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { AiCenter, type AiPart } from "./AiCenter";
import { AiSession, useAi, type Tr, errorText } from "./AiSession";
import { request, type Account, type Status } from "./MailConnections";
import { last } from "./memory";
import { revokeChat } from "./MailChat";

type Props = {
  busy: boolean;
  dirty: boolean;
  start?: AiPart;
  tr: Tr;
  onEdit: (dirty: boolean, busy: boolean) => void;
  replies: () => void;
};
const readers = (s: Status) => s.accounts.filter((a) => a.kind !== "smtp");
const current = (list: Account[]) =>
  (list.find((a) => a.id === localStorage.getItem("mail.active")) ?? list[0])
    ?.id ?? "";
export function MailboxAiSettings(props: Props) {
  const { tr: t } = props;
  const [accounts, set] = useState(() => {
    const known = last<Status>("status");
    return known && readers(known);
  });
  const [id, pick] = useState(() => (accounts ? current(accounts) : ""));
  const [failed, fail] = useState(false);
  useEffect(() => {
    let live = true;
    void request<Status>("status").then(
      (s) => {
        if (!live) return;
        const list = readers(s);
        // Someone may already be looking at another account.
        pick((id) => (list.some((a) => a.id === id) ? id : current(list)));
        set(list);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  if (!accounts)
    return (
      <p role="status" className="lateWait">
        {failed
          ? t(
              "Could not load mailboxes. Reopen settings.",
              "No se pudieron cargar las cuentas. Vuelve a abrir Ajustes.",
            )
          : t("Loading…", "Cargando…")}
      </p>
    );
  return (
    <AiSession key={id} mailbox={id || undefined}>
      <Editor
        {...props}
        accounts={accounts}
        pick={(v) => {
          if (
            props.busy ||
            (props.dirty &&
              !confirm(
                t(
                  "Discard unsaved settings?",
                  "¿Descartar los ajustes sin guardar?",
                ),
              ))
          )
            return;
          props.onEdit(false, false);
          pick(v);
        }}
      />
    </AiSession>
  );
}
function Editor({
  accounts,
  pick,
  busy,
  dirty,
  tr: t,
  onEdit,
  ...rest
}: Props & { accounts: Account[]; pick: (id: string) => void }) {
  const { profile, mailbox, changeScope, pending, refresh } = useAi();
  const [saving, wait] = useState(false);
  const [issue, warn] = useState("");
  const report = useCallback(
    (changed: boolean, pending: boolean) => onEdit(changed, pending || saving),
    [onEdit, saving],
  );
  const active = accounts.find((a) => a.id === mailbox);
  const own = profile?.independent;
  async function switchProfile() {
    if (!profile || !active || dirty || busy || saving) return;
    if (
      !confirm(
        active.address +
          "\n" +
          (own
            ? t(
                "Remove this mailbox’s independent keys and settings and use the shared profile? Review automation permissions again.",
                "¿Eliminar las claves y ajustes propios de este buzón y usar el perfil compartido? Revisa de nuevo los permisos de las automatizaciones.",
              )
            : t(
                "Start with AI off and no keys for this mailbox? Review automation permissions again.",
                "¿Empezar sin IA ni claves en este buzón? Revisa de nuevo los permisos de las automatizaciones.",
              )),
      )
    )
      return;
    wait(true);
    warn("");
    try {
      await changeScope();
      revokeChat(active.id);
      localStorage.removeItem("claraAuto." + active.id);
      await refresh();
    } catch (e) {
      warn(errorText(e, t));
    } finally {
      wait(false);
    }
  }
  const controls = (
    <section
      className="aiScope glass"
      aria-label={t("AI profile", "Perfil de IA")}
    >
      <div className="scopePick">
        <Mail size={18} aria-hidden />
        <label>
          {t("Configure AI for", "Configurar IA para")}
          <select
            value={mailbox ?? ""}
            disabled={busy || saving || pending}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">{t("This device", "Este equipo")}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.address} · {a.kind.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="scopeInfo" aria-live="polite">
        <b>
          {own
            ? t("Independent profile", "Perfil propio")
            : t("Shared profile", "Perfil compartido")}
        </b>
        <small>
          {own
            ? profile.protectedAi
              ? t(
                  "Keys, models and daily usage only for this mailbox.",
                  "Claves, modelos y consumo diario exclusivos de este buzón.",
                )
              : t(
                  "Private settings for this session only.",
                  "Ajustes propios solo durante esta sesión.",
                )
            : t(
                "Changes apply to all mailboxes using this profile.",
                "Los cambios se aplican a todas las cuentas que comparten este perfil.",
              )}
        </small>
      </div>
      {active && (
        <button
          type="button"
          className="outline"
          disabled={!profile || pending || busy || saving || dirty}
          onClick={() => void switchProfile()}
        >
          <ShieldCheck size={16} aria-hidden />
          {own
            ? t("Use shared profile", "Usar perfil compartido")
            : t("Create separate profile", "Crear perfil propio")}
        </button>
      )}
      {issue && <span role="alert">{issue}</span>}
    </section>
  );
  return (
    <AiCenter
      key={String(!!own)}
      native
      {...rest}
      scopeControl={controls}
      tr={t}
      onEdit={report}
      changingScope={saving}
    />
  );
}
