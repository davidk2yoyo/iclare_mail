// SPDX-License-Identifier: Apache-2.0
import { Minus, Square, X } from "lucide-react";
import type { Tr } from "./AiSession";
export const framed = !!(window as Window & { __iclareFrame?: boolean })
  .__iclareFrame;
function command(action: "drag" | "maximize" | "minimize" | "close" | "hide") {
  location.assign("/?frame=" + action);
}
export function WindowFrame({
  tr: t,
  title,
  close,
  busy,
}: {
  tr: Tr;
  title?: string;
  close?: () => void;
  busy?: boolean;
}) {
  if (!framed) return null;
  const minimize = t("Minimize", "Minimizar"),
    maximize = t("Maximize or restore", "Maximizar o restaurar"),
    quit = t("Close", "Cerrar");
  return (
    <div className="windowFrame">
      <div
        onMouseDown={(e) => {
          if (e.button === 0) command(e.detail === 2 ? "maximize" : "drag");
        }}
      >
        <img
          alt=""
          draggable={false}
          src={title ? "/brand/envelope.svg" : "/brand/mark.svg"}
        />
        {title || "iClare Mail"}
      </div>
      <button
        type="button"
        aria-label={minimize}
        title={minimize}
        onClick={() => command("minimize")}
      >
        <Minus />
      </button>
      <button
        type="button"
        aria-label={maximize}
        title={maximize}
        onClick={() => command("maximize")}
      >
        <Square />
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={quit}
        title={quit}
        onClick={
          close ??
          (() =>
            command(
              !title && localStorage.keepWindow === "yes" ? "hide" : "close",
            ))
        }
      >
        <X />
      </button>
    </div>
  );
}
