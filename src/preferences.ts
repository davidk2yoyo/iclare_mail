// SPDX-License-Identifier: Apache-2.0
import { useEffect } from "react";
/** Language and theme changed in another window of the app. */
export function usePreferenceChange(
  changed: (key: "lang" | "theme", value: string) => void,
) {
  useEffect(() => {
    const listen = (e: StorageEvent) => {
      if ((e.key === "lang" || e.key === "theme") && e.newValue)
        changed(e.key, e.newValue);
    };
    window.addEventListener("storage", listen);
    return () => window.removeEventListener("storage", listen);
  }, []);
}
