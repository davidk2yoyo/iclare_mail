// SPDX-License-Identifier: Apache-2.0
// The edge between the mail and Clara: dragged, moved with the arrow keys, or
// returned to its usual place with a double click. The width is remembered.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Tr } from "./AiSession";

const store = "clara.width",
  least = 300,
  /** What the mail always keeps. */
  kept = 420;
const widest = () => Math.max(least, Math.min(920, innerWidth - kept));
const fit = (n: number) => Math.round(Math.min(widest(), Math.max(least, n)));
const saved = () => {
  const n = Number(localStorage.getItem(store));
  return n >= least && n <= 2000 ? n : undefined;
};
export function useDockWidth() {
  const [width, set] = useState(saved);
  const [, resized] = useState(0);
  useEffect(() => {
    const listen = () => resized((n) => n + 1);
    addEventListener("resize", listen);
    return () => removeEventListener("resize", listen);
  }, []);
  const change = useCallback((n: number | undefined) => {
    const next = n === undefined ? undefined : fit(n);
    set(next);
    if (next) localStorage.setItem(store, String(next));
    else localStorage.removeItem(store);
  }, []);
  const shown = width && fit(width);
  return { width: shown, change, wide: !!shown && shown >= fit(620) };
}
export function DockEdge({
  t,
  width,
  change,
}: {
  t: Tr;
  width?: number;
  change: (n?: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const now = () =>
    ref.current?.parentElement?.getBoundingClientRect().width ?? 360;
  return (
    <div
      ref={ref}
      className="dockEdge"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("Width of Clara", "Ancho de Clara")}
      aria-valuemin={least}
      aria-valuemax={widest()}
      aria-valuenow={width ?? 360}
      title={t(
        "Drag to change the width. Double click to reset it.",
        "Arrastra para cambiar el ancho. Doble clic para dejarlo como estaba.",
      )}
      onDoubleClick={() => change(undefined)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 80 : 24;
        const next =
          e.key === "ArrowLeft"
            ? now() + step
            : e.key === "ArrowRight"
              ? now() - step
              : e.key === "Home"
                ? least
                : e.key === "End"
                  ? widest()
                  : undefined;
        if (next === undefined) return;
        e.preventDefault();
        change(next);
      }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const end =
          e.currentTarget.parentElement!.getBoundingClientRect().right;
        change(end - e.clientX);
      }}
    />
  );
}
