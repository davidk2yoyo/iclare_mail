// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import type { Tr } from "./AiSession";

const key = (id: string) => "mail.logo." + id;
function read(id: string) {
  try {
    const value = localStorage.getItem(key(id));
    return value &&
      value.length < 60000 &&
      /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(value)
      ? value
      : "";
  } catch {
    return "";
  }
}
function useLogo(id: string) {
  const [logo, setLogo] = useState(() => read(id));
  useEffect(() => {
    const update = () => setLogo(read(id));
    update();
    window.addEventListener(key(id), update);
    return () => window.removeEventListener(key(id), update);
  }, [id]);
  return logo;
}
export function MailboxMark({ id, color }: { id: string; color: string }) {
  const logo = useLogo(id);
  return logo ? (
    <img className="accountMark" alt="" src={logo} width={22} height={22} />
  ) : (
    <i style={{ background: color }} />
  );
}

// Re-encode the selected raster locally. Never store the uploaded file or metadata.
async function thumbnail(file: File) {
  if (file.size > 2 * 1024 * 1024) throw Error();
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const head = String.fromCharCode(...bytes);
  if (!(
    head.startsWith("\x89PNG\r\n\x1a\n") ||
    head.startsWith("\xff\xd8\xff") ||
    (head.startsWith("RIFF") && head.slice(8) === "WEBP")
  ))
    throw Error();
  const img = await createImageBitmap(file);
  try {
    if (img.width * img.height > 16000000) throw Error();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 80;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    const scale = 80 / Math.max(img.width, img.height);
    const w = img.width * scale,
      h = img.height * scale;
    ctx.drawImage(img, (80 - w) / 2, (80 - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    img.close();
  }
}
export function MailboxLogo({ id, tr }: { id: string; tr: Tr }) {
  const input = useRef<HTMLInputElement>(null);
  const logo = useLogo(id);
  const [problem, fail] = useState("");
  const [working, wait] = useState(false);
  const title = logo
    ? tr("Change logo", "Cambiar logo")
    : tr("Add logo", "Añadir logo");
  async function save(file?: File) {
    wait(true);
    fail("");
    try {
      if (file) {
        const png = await thumbnail(file).catch(() => "");
        if (!png) {
          fail(
            tr(
              "Choose a PNG, JPEG or WebP up to 2 MB and 16 MP.",
              "Elige un PNG, JPEG o WebP de hasta 2 MB y 16 MP.",
            ),
          );
          return;
        }
        localStorage.setItem(key(id), png);
      } else localStorage.removeItem(key(id));
      window.dispatchEvent(new Event(key(id)));
    } catch {
      fail(
        tr(
          "Could not save the logo on this device.",
          "No se pudo guardar el logo en este equipo.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="logoPicker">
      <input
        type="file"
        ref={input}
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label={title}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void save(f);
        }}
      />
      <button
        type="button"
        className="outline"
        disabled={working}
        onClick={() => input.current?.click()}
      >
        {logo ? (
          <img
            className="accountMark"
            alt=""
            src={logo}
            width={22}
            height={22}
          />
        ) : (
          <ImagePlus size={15} />
        )}
        {title}
      </button>
      {logo && (
        <button
          type="button"
          disabled={working}
          title={tr("Remove logo", "Quitar logo")}
          aria-label={tr("Remove logo", "Quitar logo")}
          onClick={() => void save()}
        >
          <X size={15} />
        </button>
      )}
      {problem && <small role="alert">{problem}</small>}
    </div>
  );
}
