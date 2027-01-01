// SPDX-License-Identifier: Apache-2.0
import { useRef, useState, type ClipboardEvent } from "react";
import { Circle, CloudDownload, ImagePlus, Sparkles, X } from "lucide-react";
import { errorText, useAi, type Tr } from "./AiSession";
import { isProvider } from "./ai-contract";
import { request, type Account, type Status } from "./MailConnections";
import { SignaturePreview } from "./SignaturePreview";
import {
  codeBetween,
  logoLimit,
  looksLikeCode,
  markupLimit,
  maxPictures,
  pictureType,
  picturesLimit,
  places,
  plainSignatureHTML,
  signatureLimit,
  signatureMarkup,
  webPicture,
  type SignatureStyle,
} from "./signature";
import {
  adopt,
  neededWidth,
  picturesIn,
  shrink,
  tidy,
} from "./signature-pictures";

const kinds = ["image/png", "image/jpeg", "image/webp", "image/gif"];
type Look = Pick<SignatureStyle, "logo" | "place" | "width"> & {
  pictures: string[];
};
const lookOf = (style?: SignatureStyle): Look => ({
  logo: style?.logo,
  place: style?.place,
  width: style?.width,
  pictures: style?.pictures ?? [],
});

/** Marks where the copied code goes while the rest is put in order. */
const gap = "<!--iclare-->";
const named = (src: string) => /^picture:(\d)$/.exec(src)?.[1];
export function SignatureEditor({
  account,
  others = [],
  tr,
  saved,
}: {
  account: Account;
  /** Senders whose signature can be used here too. */
  others?: Account[];
  tr: Tr;
  saved: (s: Status) => void;
}) {
  const stored = account.signatureStyle;
  const startsHtml = !!stored?.html && !stored.simple;
  const original = startsHtml ? stored.html : account.signature || "";
  const [html, format] = useState(startsHtml);
  const [value, edit] = useState(original);
  const [look, draw] = useState(() => lookOf(stored));
  const [round, crop] = useState(false);
  const [idea, suggest] = useState("");
  const [status, report] = useState("");
  const [busy, wait] = useState(false);
  const source = useRef<Blob>(undefined);
  /** The design, while the person looks at the words alone. */
  const design = useRef<{ code: string; words: string }>(undefined);
  const editor = useRef<HTMLTextAreaElement>(null);
  const { profile, invoke } = useAi();

  const plain = html ? signatureMarkup(value).text : value.trim();
  const content = html ? value : plainSignatureHTML(value.trim());
  const shown = html ? picturesIn(value) : [];
  /** A stored picture exists here, or can still be brought from the web. */
  const found = (src: string, pictures = look.pictures) =>
    named(src) ? !!pictures[Number(named(src))] : !!webPicture(src);
  const web = shown.filter((p) => /^https?:/i.test(p.src));
  const sites = [
    ...new Set(
      web.map((p) => {
        try {
          return new URL(p.src).hostname;
        } catch {
          return p.src.slice(0, 60);
        }
      }),
    ),
  ];
  const lost = shown.filter((p) => !found(p.src));
  const lenders = others.filter(
    (a) => a.id !== account.id && (a.signatureStyle?.html || a.signature),
  );
  const drawn = signatureMarkup(content).html.includes("<img");
  const filled = !!(plain || look.logo || drawn);
  const room = (next: Look = look) =>
    picturesLimit -
    (next.logo?.length ?? 0) -
    next.pictures.reduce((n, p) => n + p.length, 0);
  const tooLarge = tr(
    "That picture does not fit. Remove another one or choose a smaller one.",
    "Esa imagen no cabe. Quita otra o elige una más pequeña.",
  );

  async function work(job: () => Promise<void>, problem: string) {
    report("");
    wait(true);
    try {
      await job();
    } catch {
      report(problem);
    } finally {
      wait(false);
    }
  }
  /** The photo is redrawn from the file, so the circle can be undone. */
  const photo = (file: Blob, circle: boolean) =>
    work(
      async () => {
        if (!kinds.includes(file.type) || file.size > 20 * 1024 * 1024)
          throw Error();
        const { data } = await shrink(file, {
          max: 360,
          limit: Math.min(logoLimit, room({ ...look, logo: undefined })),
          round: circle,
        });
        source.current = file;
        crop(circle);
        draw((old) => ({
          ...old,
          logo: data,
          ...(old.logo ? {} : { place: "left" as const, width: 96 }),
        }));
      },
      tr(
        "Choose a PNG, JPEG or WebP picture.",
        "Elige una imagen PNG, JPEG o WebP.",
      ),
    );
  /** Keeps the pictures that came inside the code and names them. */
  async function embed(
    code: string,
    bring: (src: string) => Promise<Blob | undefined>,
    kept = look.pictures,
  ) {
    const pictures = [...kept];
    let missing = 0;
    const list = picturesIn(code);
    for (const [i, { tag, src }] of list.entries()) {
      const blob = await bring(src).catch(() => undefined);
      if (!blob) continue;
      try {
        if (pictures.length >= maxPictures) throw Error();
        // The first one leaves space for those that follow.
        const left = room({ ...look, pictures }),
          rest = (list.length - 1 - i) * 8000;
        const small = await shrink(blob, {
          max: neededWidth(tag),
          limit: Math.max(Math.min(left, 8000), left - rest),
        });
        code = code.replace(tag, () =>
          adopt(tag, pictures.length, small.width),
        );
        pictures.push(small.data);
      } catch {
        missing++;
      }
    }
    if (missing) report(tooLarge);
    return { code, pictures };
  }
  const inside = async (src: string) => {
    const found = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      src,
    );
    if (!found) return;
    return new Blob([Uint8Array.from(atob(found[2]), (c) => c.charCodeAt(0))], {
      type: found[1],
    });
  };
  /** Nothing changes unless all of it fits. */
  function fits(next: string, copied = "") {
    const ok =
      copied.length <= markupLimit &&
      next.length <= signatureLimit &&
      signatureMarkup(next).text.length <= 1500;
    if (!ok)
      report(
        tr(
          "That signature is too long. Copy only the signature, without the message.",
          "Esa firma es demasiado larga. Copia solo la firma, sin el mensaje.",
        ),
      );
    return ok;
  }
  function place(snippet: string, before = value, from = 0, to = 0) {
    const next = before.slice(0, from) + snippet + before.slice(to);
    if (!fits(next)) return;
    edit(next);
    suggest("");
    requestAnimationFrame(() => {
      editor.current?.focus();
      editor.current?.setSelectionRange(
        from + snippet.length,
        from + snippet.length,
      );
    });
  }
  /** A copied signature keeps its design, whether it comes as code or drawn. */
  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const text = e.clipboardData.getData("text/plain");
    const rich = e.clipboardData.getData("text/html");
    const code = looksLikeCode(text)
      ? text
      : /<(?:table|img)\b|<a\b[^>]*\bhref/i.test(rich)
        ? rich
        : "";
    if (!code) return;
    e.preventDefault();
    const { selectionStart: from, selectionEnd: to } = e.currentTarget;
    void work(
      async () => {
        // Names like picture:0 only mean something where they were saved.
        const names = picturesIn(code).filter((p) => named(p.src));
        const whole = signatureMarkup(code, webPicture).html.trim();
        const tags = picturesIn(whole).filter((p) => named(p.src));
        const holds = (text: string, pictures: string[] = []) =>
          tags.every((p) => text.includes(p.tag) && found(p.src, pictures));
        const styles = lenders.flatMap((a) => a.signatureStyle ?? []);
        const lent = !names.length
          ? undefined
          : (styles.find((s) => s.html.trim() === whole)?.pictures ??
            (holds(value + (stored?.html ?? ""), look.pictures)
              ? look.pictures
              : styles.find((s) => holds(s.html, s.pictures))?.pictures));
        // What the rest of the signature no longer uses makes space.
        const around = tidy(
          html ? value.slice(0, from) + gap + value.slice(to) : "",
          look.pictures,
        );
        const held = await embed(
          code,
          async (src) => {
            const data = named(src) && lent?.[Number(named(src))];
            return data
              ? inside("data:" + pictureType(data) + ";base64," + data)
              : inside(src);
          },
          around.pictures,
        );
        // A name nobody could resolve must not show somebody else's picture.
        const known = (src: string) => found(src, held.pictures);
        const unresolved = names.length > 0 && !lent;
        const gone =
          unresolved || picturesIn(held.code).some((p) => !known(p.src));
        const clean = signatureMarkup(held.code, (src) =>
          unresolved && named(src) ? undefined : webPicture(src),
        ).html;
        const next = html
          ? around.html.replace(gap, () => clean)
          : codeBetween(value, from, to, clean);
        if (!fits(next, held.code)) return;
        design.current = undefined;
        draw((old) => ({ ...old, pictures: held.pictures }));
        edit(next);
        format(true);
        suggest("");
        if (gone)
          report(
            tr(
              names.length
                ? "This code does not say where its pictures are. Copy the original, or use the signature of another account."
                : "Some pictures could not be copied. Add them with Insert picture.",
              names.length
                ? "Este código no dice dónde están sus imágenes. Copia el original o usa la firma de otra cuenta."
                : "Algunas imágenes no se pudieron copiar. Añádelas con Insertar imagen.",
            ),
          );
      },
      tr("Could not paste the signature.", "No se pudo pegar la firma."),
    );
  }
  const bring = () =>
    work(
      async () => {
        const wanted = [...new Set(web.map((p) => p.src))].slice(
          0,
          maxPictures,
        );
        const { pictures } = await request<{ pictures: string[] }>(
          "signature-pictures",
          { id: account.id, urls: wanted },
        );
        const own = tidy(value, look.pictures);
        const next = await embed(
          own.html,
          async (src) => {
            const data = pictures[wanted.indexOf(src)];
            return data ? inside(data) : undefined;
          },
          own.pictures,
        );
        draw((old) => ({ ...old, pictures: next.pictures }));
        edit(next.code);
        if (pictures.some((p) => !p))
          report(
            tr(
              "Some pictures did not arrive. Add them from this computer.",
              "Alguna imagen no llegó. Añádela desde este equipo.",
            ),
          );
      },
      tr(
        "The pictures could not be brought. Add them from this computer.",
        "No se pudieron traer las imágenes. Añádelas desde este equipo.",
      ),
    );
  function insert(tag: "strong" | "em" | "br") {
    const field = editor.current;
    if (!field) return;
    const { selectionStart: start, selectionEnd: end } = field;
    place(
      tag === "br"
        ? "<br>"
        : "<" + tag + ">" + value.slice(start, end) + "</" + tag + ">",
      value,
      start,
      end,
    );
  }
  const add = (file: Blob) => {
    const at = editor.current?.selectionEnd ?? value.length;
    void work(async () => {
      const own = tidy(value, look.pictures);
      if (!kinds.includes(file.type) || own.pictures.length >= maxPictures)
        throw Error();
      const small = await shrink(file, {
        limit: room({ ...look, pictures: own.pictures }),
      });
      const index = own.pictures.length;
      draw((old) => ({ ...old, pictures: [...own.pictures, small.data] }));
      place(
        adopt('<img src="" alt="">', index, Math.min(small.width, 160)),
        own.html,
        at,
        at,
      );
    }, tooLarge);
  };
  async function improve() {
    if (!profile || !isProvider(profile.writer)) {
      report(
        tr(
          "Choose a writing model in AI settings first.",
          "Elige primero un modelo de escritura en Ajustes → IA.",
        ),
      );
      return;
    }
    wait(true);
    report("");
    suggest("");
    try {
      const next = (
        await invoke("write", {
          task: "signature",
          language: tr("en", "es") as "en" | "es",
          text: plain,
        })
      ).trim();
      if (!next || next.length > 1500) throw Error("large");
      suggest(next);
    } catch (e) {
      report(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  const save = () => {
    const before = design.current?.code ?? "";
    if (
      !html &&
      /<(?:table|img)\b|style=/i.test(before) &&
      !confirm(
        tr(
          "Only the words will be saved. The design and its pictures will be lost. To keep them, cancel and go back to HTML.",
          "Se guardarán solo las palabras. Se perderán el diseño y sus imágenes. Para conservarlos, cancela y vuelve a HTML.",
        ),
      )
    )
      return;
    return work(
      async () => {
        const kept = tidy(content, html ? look.pictures : []);
        const style = {
          ...look,
          html: signatureMarkup(kept.html).html,
          pictures: kept.pictures,
          simple: !html,
        };
        const response = await request<Status>("signature", {
          id: account.id,
          signature: plain,
          style: (html || look.logo) && filled ? style : null,
        });
        const current = response.accounts.find((a) => a.id === account.id);
        const next = current?.signatureStyle;
        design.current = undefined;
        saved(response);
        const code = !!next?.html && !next.simple;
        format(code);
        edit(code ? next.html : current?.signature || "");
        draw(lookOf(next));
        report(
          filled
            ? tr("Signature saved.", "Firma guardada.")
            : tr("Signature removed.", "Firma eliminada."),
        );
      },
      tr("Could not save the signature.", "No se pudo guardar la firma."),
    );
  };
  const pick = (
    label: string,
    choose: (file: File) => void,
    Icon = ImagePlus,
  ) => (
    <label className="signatureUpload">
      <Icon size={16} aria-hidden />
      {label}
      <input
        type="file"
        accept={kinds.join(",")}
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) choose(file);
        }}
      />
    </label>
  );
  const unchanged =
    value.trim() === original &&
    html === startsHtml &&
    JSON.stringify(look) === JSON.stringify(lookOf(stored));
  return (
    <details className="mailSignature">
      <summary>{tr("Email signature", "Firma de correo")}</summary>
      <p>
        {account.address} · {account.host} ·{" "}
        {account.remember
          ? tr(
              "Saved with this sender on this device.",
              "Se guarda con este remitente en el equipo.",
            )
          : tr(
              "Available until you close the app.",
              "Disponible hasta cerrar la aplicación.",
            )}
      </p>
      {lenders.length > 0 && (
        <label className="signatureLend">
          {tr("Use the signature of", "Usar la firma de")}
          <select
            value=""
            disabled={busy}
            onChange={(e) => {
              const from = lenders.find((a) => a.id === e.target.value);
              if (!from) return;
              const style = from.signatureStyle;
              if (
                value.trim() &&
                value.trim() !== (style?.html ?? "") &&
                !confirm(
                  tr(
                    "It replaces what is written here. Continue?",
                    "Sustituye lo que hay aquí. ¿Seguir?",
                  ),
                )
              )
                return;
              const code = !!style?.html && !style.simple;
              source.current = undefined;
              design.current = undefined;
              crop(false);
              format(code);
              edit(code ? style.html : from.signature || "");
              draw(lookOf(style));
              suggest("");
              report(
                tr(
                  "Copied with its pictures. Check your details and save.",
                  "Copiada con sus imágenes. Revisa tus datos y guarda.",
                ),
              );
            }}
          >
            <option value="">{tr("Another account…", "Otra cuenta…")}</option>
            {lenders.map((a) => (
              <option key={a.id} value={a.id}>
                {a.address}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="signatureLayout">
        {pick(
          look.logo
            ? tr("Change photo", "Cambiar foto")
            : tr("Add photo or logo", "Añadir foto o logo"),
          (file) => void photo(file, round),
        )}
        {look.logo && (
          <>
            <label>
              {tr("Position", "Posición")}
              <select
                value={look.place ?? "top"}
                disabled={busy}
                onChange={(e) =>
                  draw({ ...look, place: e.target.value as Look["place"] })
                }
              >
                {places.map((p) => (
                  <option key={p} value={p}>
                    {
                      {
                        left: tr("Left", "Izquierda"),
                        right: tr("Right", "Derecha"),
                        top: tr("Above", "Arriba"),
                      }[p]
                    }
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr("Size", "Tamaño")}
              <select
                value={look.width ?? ""}
                disabled={busy}
                onChange={(e) =>
                  draw({ ...look, width: Number(e.target.value) || undefined })
                }
              >
                <option value="">{tr("Automatic", "Automático")}</option>
                <option value="64">{tr("Small", "Pequeña")}</option>
                <option value="96">{tr("Medium", "Mediana")}</option>
                <option value="140">{tr("Large", "Grande")}</option>
                <option value="200">{tr("Extra large", "Muy grande")}</option>
              </select>
            </label>
            {source.current && (
              <button
                type="button"
                className="outline"
                aria-pressed={round}
                disabled={busy}
                onClick={() => void photo(source.current!, !round)}
              >
                <Circle size={15} />
                {tr("Round", "Redonda")}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                source.current = undefined;
                crop(false);
                draw({ pictures: look.pictures });
              }}
            >
              <X size={15} />
              {tr("Remove photo", "Quitar foto")}
            </button>
          </>
        )}
      </div>
      <div className="signatureModes">
        <button
          type="button"
          className="outline"
          aria-pressed={!html}
          onClick={() => {
            if (html) {
              design.current = { code: value, words: plain };
              edit(plain);
              format(false);
              if (/<(?:table|img)\b|style=/i.test(value))
                report(
                  tr(
                    "Here you only see the words. Go back to HTML without changing them to keep the design.",
                    "Aquí solo ves las palabras. Vuelve a HTML sin cambiarlas para conservar el diseño.",
                  ),
                );
            }
          }}
        >
          {tr("Text", "Texto")}
        </button>
        <button
          type="button"
          className="outline"
          aria-pressed={html}
          onClick={() => {
            if (!html) {
              const kept = design.current;
              edit(
                kept && kept.words === value
                  ? kept.code
                  : plainSignatureHTML(value),
              );
              format(true);
              report("");
            }
          }}
        >
          HTML
        </button>
        {html && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => insert("strong")}
            >
              <b>{tr("Bold", "Negrita")}</b>
            </button>
            <button type="button" disabled={busy} onClick={() => insert("em")}>
              <em>{tr("Italic", "Cursiva")}</em>
            </button>
            <button type="button" disabled={busy} onClick={() => insert("br")}>
              {tr("Line break", "Salto de línea")}
            </button>
            {pick(tr("Insert picture", "Insertar imagen"), add)}
          </>
        )}
      </div>
      <textarea
        ref={editor}
        spellCheck={!html}
        aria-label={tr("Signature", "Firma")}
        placeholder={tr(
          "Your name, role and contact information. You can also paste a signature from another program.",
          "Tu nombre, cargo y datos de contacto. También puedes pegar una firma de otro programa.",
        )}
        rows={html ? 6 : 4}
        disabled={busy}
        maxLength={html ? signatureLimit : 1500}
        value={value}
        onPaste={paste}
        onChange={(e) => {
          edit(e.target.value);
          suggest("");
          report("");
        }}
      />
      {web.length > 0 && (
        <div className="signatureWeb">
          <span>
            {web.length +
              tr(
                web.length === 1
                  ? " picture is on the web, at "
                  : " pictures are on the web, at ",
                web.length === 1
                  ? " imagen está en la web, en "
                  : " imágenes están en la web, en ",
              ) +
              sites.join(", ") +
              tr(
                ". Bring them so they travel inside your mail. Those sites, or the ones they lead to, will see this computer. Decide before saving.",
                ". Tráelas para que viajen dentro del correo. Esos sitios, o los que enlacen, verán este equipo. Decide antes de guardar.",
              )}
          </span>
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={() => void bring()}
          >
            <CloudDownload size={15} />
            {tr("Bring pictures", "Traer imágenes")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              let code = value;
              for (const { tag } of web) code = code.replace(tag, "");
              edit(code);
            }}
          >
            {tr("Leave them out", "Seguir sin ellas")}
          </button>
        </div>
      )}
      {lost.length > 0 && (
        <p className="signatureWeb">
          {tr(
            "Some pictures could not be copied. Add them with Insert picture.",
            "Algunas imágenes no se pudieron copiar. Añádelas con Insertar imagen.",
          )}
        </p>
      )}
      {filled && (
        <div className="signatureReview">
          <small>{tr("Preview", "Vista previa")}</small>
          <SignaturePreview
            text={plain}
            style={
              html || look.logo
                ? { ...look, html: content, revision: "" }
                : undefined
            }
            tr={tr}
          />
        </div>
      )}
      {idea && (
        <section className="signatureIdea">
          <b>{tr("Suggested signature", "Firma sugerida")}</b>
          <p dir="auto">{idea}</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (
                html &&
                /<(?:table|img)\b/i.test(value) &&
                !confirm(
                  tr(
                    "The suggestion replaces the design and the pictures inside it. Continue?",
                    "La sugerencia sustituye el diseño y las imágenes que tiene dentro. ¿Seguir?",
                  ),
                )
              )
                return;
              edit(html ? plainSignatureHTML(idea) : idea);
              suggest("");
            }}
          >
            {tr("Use suggestion", "Usar sugerencia")}
          </button>
          <button type="button" onClick={() => suggest("")}>
            {tr("Discard", "Descartar")}
          </button>
        </section>
      )}
      <button
        type="button"
        className="outline"
        disabled={busy || !plain}
        onClick={improve}
      >
        <Sparkles size={15} />
        {tr("Improve with AI", "Mejorar con IA")}
      </button>
      <button
        className="outline"
        disabled={busy || !!idea || unchanged || web.length > 0}
        onClick={() => void save()}
      >
        {filled || !original
          ? tr("Save signature", "Guardar firma")
          : tr("Remove signature", "Eliminar firma")}
      </button>
      <span role="status">{status}</span>
    </details>
  );
}
