// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, CircleAlert, X } from "lucide-react";
import type { Tr } from "./AiSession";

type Notice = {
  url: string;
  name: string;
  state: "started" | "saved" | "interrupted" | "unknown";
};
type Result = { url: string; path: string; saved: boolean };

export function useDownloads(tr: Tr) {
  const [notices, set] = useState<Notice[]>([]);
  const pending = useRef(new Map<string, string>());
  const timers = useRef(new Map<string, number>());
  function dismiss(url: string) {
    window.clearTimeout(timers.current.get(url));
    timers.current.delete(url);
    set((list) => list.filter((item) => item.url !== url));
  }
  function notify(item: Notice) {
    window.clearTimeout(timers.current.get(item.url));
    set((list) => [...list.filter((n) => n.url !== item.url), item].slice(-4));
    timers.current.set(
      item.url,
      window.setTimeout(() => dismiss(item.url), 10000),
    );
  }
  useEffect(() => {
    function finished(e: Event) {
      const result = (e as CustomEvent<Result>).detail;
      const name = pending.current.get(result?.url);
      if (
        !name ||
        typeof result.saved !== "boolean" ||
        typeof result.path !== "string"
      )
        return;
      pending.current.delete(result.url);
      notify({
        url: result.url,
        name: (result.saved && result.path) || name,
        state: result.saved ? "saved" : "interrupted",
      });
    }
    window.addEventListener("iclare-download", finished);
    return () => {
      window.removeEventListener("iclare-download", finished);
      for (const timer of timers.current.values()) window.clearTimeout(timer);
      timers.current.clear();
      pending.current.clear();
    };
  }, []);
  function save(blob: Blob, name: string) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = name;
    const desktop = (window as Window & { __iclareDownloadEvents?: boolean })
      .__iclareDownloadEvents;
    if (desktop) pending.current.set(url, name);
    notify({ url, name, state: "started" });
    try {
      link.click();
    } catch {
      pending.current.delete(url);
      notify({ url, name, state: "interrupted" });
    }
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      if (pending.current.delete(url)) notify({ url, name, state: "unknown" });
    }, 60000);
  }
  const messages = (
    <div
      className="downloadNotices"
      role="status"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {notices.map(({ url, state, name }) => (
        <div key={url} className={"downloadReceipt " + state}>
          {state === "saved" ? (
            <CheckCircle2 size={20} />
          ) : state === "started" ? (
            <Download size={20} />
          ) : (
            <CircleAlert size={20} />
          )}
          <div>
            <strong>
              {state === "saved"
                ? tr("File saved", "Archivo guardado")
                : state === "interrupted"
                  ? tr(
                      "Download interrupted or cancelled",
                      "Descarga interrumpida o cancelada",
                    )
                  : state === "unknown"
                    ? tr(
                        "Could not confirm. Check Downloads.",
                        "Sin confirmación. Revisa Descargas.",
                      )
                    : tr(
                        "Download started. Check Downloads.",
                        "Descarga iniciada. Revisa Descargas.",
                      )}
            </strong>
            <bdi dir="ltr">{name}</bdi>
          </div>
          <button
            aria-label={tr("Dismiss notification", "Cerrar aviso")}
            onClick={() => dismiss(url)}
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
  function interrupted(name: string) {
    notify({ url: crypto.randomUUID(), name, state: "interrupted" });
  }
  return { save, messages, interrupted };
}
