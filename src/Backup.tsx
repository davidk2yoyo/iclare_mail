// SPDX-License-Identifier: Apache-2.0
import type { Tr } from "./AiSession";
import { useState } from "react";
const keys: Record<string, RegExp> = {
  lang: /^(es|en)$/,
  theme: /^(dark|light)$/,
  privateList: /^(yes|no)$/,
  undoSeconds: /^([1-9]\d?|1[01]\d|120)$/,
  autoRead: /^(on|off)$/,
  quietFrom: /^(?:[0-9]|1\d|2[0-3])$/,
  quietTo: /^(?:[0-9]|1\d|2[0-3])$/,
};
export function Backup({ tr }: { tr: Tr }) {
  const [error, warn] = useState(false);
  return (
    <details className="mailProof">
      <summary>
        {tr("Export or restore settings", "Exportar o restaurar ajustes")}
      </summary>
      <p>
        {tr(
          "Display, language, undo and quiet hours only. No passwords, accounts or permissions.",
          "Solo presentación, idioma, deshacer y horario de silencio. Se excluyen contraseñas, cuentas y permisos.",
        )}
      </p>
      <button
        className="outline"
        onClick={() => {
          const settings = Object.fromEntries(
            Object.keys(keys)
              .filter((k) => keys[k].test(localStorage[k]))
              .map((k) => [k, localStorage[k]]),
          );
          const link = document.createElement("a");
          link.download = "iclare-settings.json";
          link.href = URL.createObjectURL(
            new Blob([JSON.stringify({ version: 1, settings })], {
              type: "application/json",
            }),
          );
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        }}
      >
        {tr("Export settings", "Exportar ajustes")}
      </button>
      <label>
        {tr("Restore settings", "Restaurar ajustes")}
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 8192) throw Error();
              const { version, settings } = JSON.parse(await file.text());
              if (
                version !== 1 ||
                !settings ||
                !Object.entries(settings).length ||
                !Object.entries(settings).every(
                  ([k, v]) =>
                    Object.hasOwn(keys, k) &&
                    typeof v === "string" &&
                    keys[k].test(v),
                )
              )
                throw Error();
              if (
                confirm(
                  tr(
                    "Restore these settings and reload?",
                    "¿Restaurar estos ajustes y recargar?",
                  ),
                )
              ) {
                for (const k of Object.keys(settings))
                  localStorage.setItem(k, settings[k]);
                location.reload();
              }
            } catch {
              warn(true);
            }
          }}
        />
      </label>
      {error && <p role="alert">{tr("Invalid backup", "Copia no válida")}</p>}
    </details>
  );
}
