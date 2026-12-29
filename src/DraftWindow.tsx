import { useEffect, useState } from "react";
import { LiveComposer, type Draft } from "./LiveComposer";
import type { Account } from "./MailConnections";
import type { Tr } from "./AiSession";
import { nativeHeaders } from "./launch";
import { usePreferenceChange } from "./preferences";
type Envelope = { initial: Draft; source?: string; accounts: Account[] };
const native = (window as Window & { __iclareWindows?: boolean })
  .__iclareWindows;
const id = new URLSearchParams(location.search).get("draft");
export const detached = !!id && /^[a-f0-9]{32}$/.test(id);
function channel(name: string) {
  return new BroadcastChannel(
    "draft:" + name + ":" + nativeHeaders["x-iclare-launch"],
  );
}

// Exchange the draft once, in memory. Only a random identifier enters navigation history.
export function openDraft(
  data: Envelope,
  failed: () => void,
  sent: (message: string) => void,
) {
  if (!nativeHeaders["x-iclare-launch"] || native === undefined) return false;
  const name = crypto.randomUUID().replaceAll("-", "");
  const bus = channel(name);
  const timeout = window.setTimeout(() => {
    bus.close();
    failed();
  }, 15000);
  bus.onmessage = (event) => {
    if (event.data !== "ready") return;
    window.clearTimeout(timeout);
    bus.onmessage = ({ data }) => {
      if (data?.closed === true) {
        if (typeof data.message === "string") sent(data.message);
        bus.close();
      }
    };
    bus.postMessage(data);
  };
  const url = "/?draft=" + name;
  if (native) location.assign(url);
  else if (!window.open(url, "_blank", "popup,width=860,height=730")) {
    window.clearTimeout(timeout);
    bus.close();
    return false;
  }
  return true;
}
function finish() {
  if (native) location.assign("/?close=" + id);
  else window.close();
}
export function DraftWindow() {
  const [draft, set] = useState<Envelope>();
  const [failed, fail] = useState(false);
  const [bus] = useState(() => channel(id!));
  const [dark, theme] = useState(localStorage.theme === "dark");
  const [lang, language] = useState(
    () =>
      localStorage.lang ?? (navigator.language.startsWith("es") ? "es" : "en"),
  );
  const tr: Tr = (en, es) => (lang === "es" ? es : en);
  usePreferenceChange((key, value) =>
    key === "lang" ? language(value) : theme(value === "dark"),
  );
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    const timer = window.setTimeout(() => fail(true), 16000);
    const leave = () => {
      bus.postMessage({ closed: true });
      bus.close();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("iclare-close", finish);
    bus.onmessage = ({ data }) => {
      window.clearTimeout(timer);
      window.removeEventListener("iclare-close", finish);
      bus.onmessage = null;
      set(data);
    };
    bus.postMessage("ready");
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("iclare-close", finish);
      window.removeEventListener("pagehide", leave);
      bus.close();
    };
  }, [bus]);
  return (
    <div className={"app nativeMail draftWindow" + (dark ? " dark" : "")}>
      {draft ? (
        <LiveComposer
          {...draft}
          detached
          local
          tr={tr}
          close={(message) => {
            bus.postMessage({ closed: true, message });
            finish();
          }}
        />
      ) : (
        <div className="nativeStart" role="status">
          {failed
            ? tr(
                "Open this draft again from your inbox.",
                "Vuelve a abrir el borrador desde la bandeja.",
              )
            : tr("Opening…", "Abriendo…")}
          <button onClick={finish}>{tr("Close", "Cerrar")}</button>
        </div>
      )}
    </div>
  );
}
