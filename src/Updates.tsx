// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Bug,
  Check,
  ChevronDown,
  Copy,
  Download,
  FolderOpen,
  History,
  Lightbulb,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import { version } from "./desktop-version";
import "./updates.css";

type Channel = "stable" | "beta";
type Package = { file: string; size: number; digest: string };
type Release = {
  tag: string;
  version: string;
  beta: boolean;
  es: string;
  en: string;
  package?: Package;
};
type Catalog = {
  history: Release[];
  offer?: Release & { package: Package };
  missing: boolean;
};
type Diagnostic = {
  system: string;
  readers: number;
  smtp: number;
  synced: number;
  busy: number;
  vault: boolean;
};
const day = 86400000;
const api = <T,>(action: string, args: object = {}) =>
  request<T>("updates", { action, ...args });

export function useUpdates() {
  const [channel, setChannel] = useState<Channel>(
    localStorage.updateChannel === "stable" ? "stable" : "beta",
  );
  const [auto, setAuto] = useState(localStorage.updateAuto === "yes");
  const [catalog, setCatalog] = useState<Catalog>();
  const [busy, setBusy] = useState<"check" | "download">();
  const locked = useRef(false);
  const [failure, fail] = useState<"check" | "download">();
  const [folder, saved] = useState("");
  const [later, postpone] = useState<string>(localStorage.updateLater || "");
  const offer = catalog?.offer;
  const check = useCallback(
    async (automatic = false) => {
      if (locked.current) return;
      const key = "lastCheck-" + channel;
      if (automatic && Date.now() - Number(localStorage[key] || 0) < day)
        return;
      locked.current = true;
      if (automatic) localStorage[key] = String(Date.now());
      setBusy("check");
      fail(undefined);
      try {
        const data = await api<Catalog>("check", { channel });
        setCatalog(data);
        saved("");
        localStorage[key] = String(Date.now());
      } catch {
        fail("check");
        setCatalog(undefined);
      } finally {
        locked.current = false;
        setBusy(undefined);
      }
    },
    [channel],
  );
  useEffect(() => {
    if (!auto || folder) return;
    const timer = setTimeout(() => void check(true), 3500);
    const repeat = setInterval(() => void check(true), 3600000);
    return () => {
      clearTimeout(timer);
      clearInterval(repeat);
    };
  }, [auto, channel, check, folder]);
  function choose(next: Channel) {
    if (locked.current) return;
    setChannel(next);
    localStorage.updateChannel = next;
    setCatalog(undefined);
    fail(undefined);
    saved("");
  }
  function toggle(enabled: boolean) {
    setAuto(enabled);
    localStorage.updateAuto = enabled ? "yes" : "no";
  }
  async function download() {
    if (!offer || locked.current || folder) return;
    locked.current = true;
    setBusy("download");
    fail(undefined);
    try {
      const result = await api<{ folder: string }>("download", {
        channel,
        tag: offer.tag,
        digest: offer.package.digest,
        size: offer.package.size,
      });
      saved(result.folder);
    } catch {
      fail("download");
      setCatalog(undefined);
    } finally {
      locked.current = false;
      setBusy(undefined);
    }
  }
  const snoozed =
    offer &&
    later.split("|")[0] === offer.tag &&
    Number(later.split("|")[1]) > Date.now();
  function remind() {
    if (!offer) return;
    const until = offer.tag + "|" + (Date.now() + day);
    localStorage.updateLater = until;
    postpone(until);
  }
  useEffect(() => {
    if (!snoozed) return;
    const timer = setTimeout(
      () => postpone(""),
      Math.min(day, Number(later.split("|")[1]) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [snoozed, later]);
  return {
    auto,
    channel,
    choose,
    toggle,
    check,
    busy,
    failure,
    catalog,
    offer,
    download,
    folder,
    remind,
    notice: !!offer && !snoozed && !busy && !folder,
  };
}
type Props = { u: ReturnType<typeof useUpdates>; tr: Tr };
export function UpdateNotice({ u, tr: t, view }: { view: () => void } & Props) {
  if (!u.notice || !u.offer) return null;
  return (
    <div className="releaseToast" aria-live="polite">
      <strong>
        <Download size={17} />{" "}
        {t("Update available", "Actualización disponible")} · {u.offer.tag}
      </strong>
      <div>
        <button onClick={view}>{t("What's new", "Ver novedades")}</button>
        <button onClick={u.remind}>
          {t("Remind me tomorrow", "Recordarme mañana")}
        </button>
      </div>
    </div>
  );
}

export function Updates({ u, tr: t }: Props) {
  const { offer, catalog, busy, failure, folder } = u;
  const [report, setReport] = useState<Diagnostic>();
  const [message, say] = useState<"copied" | "copy" | "failed" | "open">();
  const diagnostic =
    report &&
    [
      "iClare Mail " + version + " · " + report.system,
      t("Reading accounts", "Cuentas de lectura") + " · " + report.readers,
      t("Synced in the last hour", "Sincronizadas en la última hora") +
        " · " +
        report.synced,
      "SMTP · " + report.smtp,
      t("Busy connections", "Conexiones ocupadas") + " · " + report.busy,
      t("Secure storage", "Almacenamiento seguro") +
        " · " +
        (report.vault
          ? t("Available", "Disponible")
          : t("Unavailable", "No disponible")),
    ].join("\n");
  const note = (r: Release) => t(r.en, r.es);
  const size =
    offer &&
    (offer.package.size / 1048576).toLocaleString(t("en", "es"), {
      maximumFractionDigits: 1,
    }) + " MiB";
  async function open(action: "idea" | "bug" | "folder") {
    say(undefined);
    try {
      await api(action);
    } catch {
      say("open");
    }
  }
  const label = t("Check for updates", "Buscar actualizaciones");
  function status() {
    if (busy === "check") return t("Checking GitHub…", "Consultando GitHub…");
    if (busy === "download")
      return t("Downloading and verifying…", "Descargando y verificando…");
    if (folder) return t("Download verified", "Descarga verificada");
    if (offer) return t("New version", "Nueva versión") + " · " + offer.tag;
    if (failure)
      return t(
        "Could not verify the update",
        "No se pudo verificar la actualización",
      );
    if (catalog?.missing)
      return t(
        "No verified package for this device",
        "Sin paquete verificado para este equipo",
      );
    if (catalog)
      return t("No newer version found", "No hay una versión más reciente");
    return "iClare Mail";
  }
  return (
    <div className="updatesPage">
      <div className="updatesBody">
        <h2>{t("Updates", "Actualizaciones")}</h2>
        <div className="releaseCard">
          <div className="updateRow">
            <img width="48" height="48" src="/brand/mark.svg" alt="" />
            <div aria-live="polite">
              <strong>{status()}</strong>
              <span>
                {t("Installed version", "Versión instalada")} · {version}
              </span>
            </div>
            {folder ? (
              <button className="primary" onClick={() => open("folder")}>
                <FolderOpen />
                {t("Open folder", "Abrir carpeta")}
              </button>
            ) : offer ? (
              <button
                className="primary"
                disabled={!!busy}
                onClick={u.download}
              >
                <Download />
                {t("Download", "Descargar")} · {size}
              </button>
            ) : (
              <button
                disabled={!!busy}
                className="primary"
                onClick={() => u.check()}
              >
                <RefreshCw />
                {label}
              </button>
            )}
          </div>
          {failure && (
            <p role="alert">
              {failure === "download"
                ? t(
                    "The download failed or the package changed. Check again before installing.",
                    "La descarga falló o cambió el paquete. Vuelve a buscar antes de instalar.",
                  )
                : t(
                    "Check your connection or try again later.",
                    "Revisa tu conexión o vuelve a intentarlo más tarde.",
                  )}
            </p>
          )}
          {offer && (
            <div className="releaseInfo">
              {folder ? (
                <p>
                  {t("In Downloads, open", "En Descargas, abre")}{" "}
                  <b>
                    {folder}/{offer.package.file}
                  </b>
                  .{" "}
                  {t(
                    "Close iClare Mail before installing.",
                    "Cierra iClare Mail antes de instalar.",
                  )}
                </p>
              ) : (
                <p>{note(offer)}</p>
              )}
              <div>
                <ShieldCheck size={17} />
                {t(
                  "SHA-256 integrity check only. Install manually and keep system protections on.",
                  "Solo se comprueba la integridad con SHA-256. Instala manualmente y mantén activas las protecciones del sistema.",
                )}
              </div>
            </div>
          )}
        </div>
        <div className="updateGroup">
          <label className="updateRow">
            <div>
              <b>{t("Update channel", "Canal de actualizaciones")}</b>
              <span>
                {u.channel === "beta"
                  ? t(
                      "Includes early versions for testing.",
                      "Incluye versiones de prueba y estables.",
                    )
                  : t("Only stable releases.", "Solo versiones estables.")}
              </span>
            </div>
            <select
              aria-label={t("Update channel", "Canal de actualizaciones")}
              value={u.channel}
              disabled={!!busy}
              onChange={(e) => u.choose(e.target.value as Channel)}
            >
              <option value="beta">Beta</option>
              <option value="stable">{t("Stable", "Estable")}</option>
            </select>
          </label>
          <label className="updateRow">
            <div>
              <b>{t("Check automatically", "Buscar automáticamente")}</b>
              <span>
                {t(
                  "Check GitHub daily while the app is open. Downloads always require a click.",
                  "Consulta GitHub cada día con la app abierta. Tú decides cuándo descargar.",
                )}
              </span>
            </div>
            <input
              type="checkbox"
              role="switch"
              checked={u.auto}
              onChange={(e) => u.toggle(e.target.checked)}
            />
          </label>
          <details>
            <summary>
              <History />
              {t("Release history", "Historial de versiones")}
              <ChevronDown />
            </summary>
            {catalog && !catalog.history.length && (
              <p>
                {t(
                  "No releases found in this channel.",
                  "Sin publicaciones en este canal.",
                )}
              </p>
            )}
            {catalog?.history.map((r) => (
              <div className="releaseItem" key={r.tag}>
                <b>{r.tag}</b>
                <p>{note(r)}</p>
              </div>
            ))}
            <button disabled={!!busy} onClick={() => u.check()}>
              <RefreshCw />
              {t("Refresh from GitHub", "Consultar GitHub")}
            </button>
          </details>
        </div>
        <h3>{t("Help and feedback", "Ayuda y comentarios")}</h3>
        <div className="updateGroup">
          <div className="updateRow">
            <div>
              <b>{t("Connection diagnostics", "Diagnóstico de conexiones")}</b>
              <span>
                {t(
                  "Local session summary. No mail, addresses or keys.",
                  "Resumen local de sesiones. Sin mensajes, direcciones ni claves.",
                )}
              </span>
            </div>
            <button
              onClick={async () => {
                say(undefined);
                try {
                  setReport(await api<Diagnostic>("diagnose"));
                } catch {
                  setReport(undefined);
                  say("failed");
                }
              }}
            >
              <Activity />
              {t("Review", "Revisar")}
            </button>
          </div>
          {diagnostic && (
            <div className="diagnostic">
              <pre>{diagnostic}</pre>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(diagnostic);
                    say("copied");
                  } catch {
                    say("copy");
                  }
                }}
              >
                {message === "copied" ? <Check /> : <Copy />}
                {message === "copied"
                  ? t("Copied", "Copiado")
                  : t("Copy summary", "Copiar resumen")}
              </button>
            </div>
          )}
          <div className="updateFeedback">
            <span>
              {t(
                "GitHub issues are public. Nothing is attached automatically.",
                "Los reportes en GitHub son públicos. No se adjunta nada automáticamente.",
              )}
            </span>
            <button onClick={() => open("bug")}>
              <Bug />
              {t("Report an issue", "Reportar un error")}
              <ArrowUpRight />
            </button>
            <button onClick={() => open("idea")}>
              <Lightbulb />
              {t("Suggest an idea", "Proponer una idea")}
              <ArrowUpRight />
            </button>
          </div>
        </div>
        {message && message !== "copied" && (
          <p role="alert">
            {message === "copy"
              ? t(
                  "Select the text and copy manually.",
                  "Selecciona el texto y cópialo manualmente.",
                )
              : message === "open"
                ? t(
                    "Could not open the external app.",
                    "No se pudo abrir la aplicación externa.",
                  )
                : t("Diagnostics unavailable.", "Diagnóstico no disponible.")}
          </p>
        )}
      </div>
    </div>
  );
}
