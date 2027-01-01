import {
  useLayoutEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from "react";
import { Schema, Slice, type Node } from "prosemirror-model";
import {
  EditorState,
  NodeSelection,
  TextSelection,
  type Command,
} from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import {
  baseKeymap,
  chainCommands,
  splitBlockAs,
  toggleMark,
} from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo } from "prosemirror-history";
import {
  Bold,
  Italic,
  Underline,
  Paperclip,
  ImagePlus,
  List,
  ListOrdered,
  Link2,
  AlignCenter,
  AlignRight,
  TextQuote,
} from "lucide-react";
import {
  choices,
  formats,
  imageLimits,
  imageWidths,
  mailLink,
  plainLines as plain,
  type Format,
} from "./mail-format";
import { Undo2, Redo2, RemoveFormatting } from "lucide-react";
import { IconButton } from "./ui";
import { pastedLines, pasteLimit } from "./paste";
import { pictureUrl, shrink } from "./signature-pictures";
import type { Run, Content } from "./core";
import "prosemirror-view/style/prosemirror.css";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: {
      content: "(text | image)*",
      attrs: {
        list: { default: null },
        align: { default: null },
        quote: { default: null },
      },
      toDOM: ({ attrs }) => [
        "div",
        {
          "data-list": attrs.list,
          "data-align": attrs.align,
          "data-quote": attrs.quote && "true",
        },
        0,
      ],
      parseDOM: [{ tag: "div" }],
    },
    text: { inline: true },
    image: {
      inline: true,
      attrs: { data: {}, width: { default: null } },
      draggable: false,
      toDOM: ({ attrs }) => [
        "img",
        {
          src: pictureUrl(attrs.data),
          alt: "",
          ...(attrs.width ? { width: attrs.width } : {}),
        },
      ],
    },
  },
  marks: {
    font: {
      attrs: { value: {} },
      toDOM: (m) => ["span", { style: "font-family:" + m.attrs.value }, 0],
    },
    size: {
      attrs: { value: {} },
      toDOM: (m) => ["span", { style: "font-size:" + m.attrs.value + "px" }, 0],
    },
    color: {
      attrs: { value: {} },
      toDOM: (m) => ["span", { style: "color:" + m.attrs.value }, 0],
    },
    bold: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }] },
    italic: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }] },
    underline: { toDOM: () => ["u", 0], parseDOM: [{ tag: "u" }] },
    link: {
      attrs: { value: {} },
      inclusive: false,
      toDOM: (m) => ["a", { href: m.attrs.value, title: m.attrs.value }, 0],
    },
  },
});
const marks = ["bold", "italic", "underline"] as const;
const shapes = ["list", "align", "quote"] as const;
type Shape = { list?: Run["list"]; align?: Run["align"]; quote?: boolean };
/** Changes every line in the selection. Pressing the same choice removes it. */
function shape(next: Shape | null): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const found: [number, Node][] = [];
    state.doc.nodesBetween(from, to, (node, at) => {
      if (node.type === schema.nodes.paragraph) found.push([at, node]);
    });
    const key = next && (Object.keys(next)[0] as keyof Shape);
    const off = key && found.every(([, n]) => n.attrs[key] === next[key]);
    const tx = state.tr;
    for (const [at, node] of found)
      tx.setNodeMarkup(
        at,
        undefined,
        key ? { ...node.attrs, [key]: off ? null : next[key] } : null,
      );
    dispatch?.(tx.scrollIntoView());
    return true;
  };
}
/** Enter on an empty item, or Backspace at its start, leaves the list. */
const leave =
  (empty: boolean): Command =>
  (state, dispatch) => {
    const { $from, empty: caret } = state.selection;
    const { list, quote } = $from.parent.attrs;
    if (
      !caret ||
      (!list && !quote) ||
      $from.parentOffset ||
      (empty && $from.parent.content.size)
    )
      return false;
    dispatch?.(
      state.tr.setNodeMarkup($from.before(), undefined, {
        ...$from.parent.attrs,
        ...(list ? { list: null } : { quote: null }),
      }),
    );
    return true;
  };
const split: Command = (state, dispatch) =>
  splitBlockAs((node) => ({ type: node.type, attrs: node.attrs }))(
    state,
    dispatch &&
      ((tx) => {
        const kept = state.storedMarks ?? state.selection.$to.marks();
        dispatch(
          tx.ensureMarks(kept.filter((m) => m.type !== schema.marks.link)),
        );
      }),
  );
function doc(lines: Run[][]) {
  return schema.node(
    "doc",
    null,
    lines.map((line) =>
      schema.node(
        "paragraph",
        line[0] && {
          list: line[0].list ?? null,
          align: line[0].align ?? null,
          quote: line[0].quote ?? null,
        },
        line
          .filter((run) => run.text || run.image)
          .map((run) =>
            run.image
              ? schema.node(
                  "image",
                  { data: run.image, width: run.width ?? null },
                  undefined,
                  run.link && mailLink(run.link) === run.link
                    ? [schema.marks.link.create({ value: run.link })]
                    : [],
                )
              : schema.text(run.text, [
                  ...marks
                    .filter((m) => run[m])
                    .map((m) => schema.marks[m].create()),
                  ...(run.link && mailLink(run.link) === run.link
                    ? [schema.marks.link.create({ value: run.link })]
                    : []),
                  ...formats
                    .filter((m) => run[m])
                    .map((m) => schema.marks[m].create({ value: run[m] })),
                ]),
          ),
      ),
    ),
  );
}
function content(node: Node) {
  const lines: Run[][] = [];
  node.forEach((p) => {
    const line: Run[] = [];
    p.forEach((child) => {
      const linked = schema.marks.link.isInSet(child.marks);
      if (child.type === schema.nodes.image) {
        const { data, width } = child.attrs;
        line.push({
          text: "",
          image: data,
          ...(width ? { width } : {}),
          ...(linked ? { link: linked.attrs.value } : {}),
        });
        return;
      }
      const run: Run = { text: child.text! };
      for (const m of marks)
        if (schema.marks[m].isInSet(child.marks)) run[m] = true;
      for (const m of formats) {
        const mark = schema.marks[m].isInSet(child.marks);
        if (mark) run[m] = mark.attrs.value;
      }
      if (linked) run.link = linked.attrs.value;
      line.push(run);
    });
    const { list, align, quote } = p.attrs;
    if (list || align || quote) {
      if (!line.length) line.push({ text: "" });
      if (list) line[0].list = list;
      if (align) line[0].align = align;
      if (quote) line[0].quote = true;
    }
    lines.push(line);
  });
  return { lines, body: node.textBetween(0, node.content.size, "\n") };
}
export type TextRange = { text: string; apply: (next: string) => boolean };
export type Writing = {
  selection: () => TextRange | undefined;
  replace: (text: string) => void;
  focus: () => void;
  insert: (text: string) => void;
  append: (text: string) => void;
  /** Puts pictures where the cursor is. False when they do not fit. */
  picture: (files: File[]) => Promise<boolean>;
};
const isPicture = (f: File) => /^image\/(png|jpe?g|webp|bmp)$/.test(f.type);
/** Only pictures, so they belong in the text and not below it. */
export const onlyPictures = (files: Iterable<File>) => {
  const all = [...files];
  return all.length > 0 && all.every(isPicture);
};
type Tr = (a: string, b: string) => string;
export function WritingArea({
  ref,
  value,
  update,
  tr,
  attach,
  tools,
  children,
}: {
  ref: Ref<Writing>;
  value: Content;
  update: (v: Pick<Content, "lines" | "body">) => void;
  tr: Tr;
  attach?: (inline: boolean) => void;
  tools?: ReactNode;
  children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(update);
  latest.current = update;
  const [pressed, set] = useState<string[]>([]);
  const [selected, select] = useState<Partial<Record<Format, string>>>({});
  const [form, reshape] = useState<Shape>({});
  const [link, setLink] = useState<string>();
  const [wrong, mark] = useState(false);
  const [chosen, choose] = useState<{ at: number; width: number | null }>();
  const [refused, refuse] = useState(false);
  const pictures = useRef<HTMLInputElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  /** The whole link around the cursor, so it can be changed without selecting. */
  function linkAt() {
    const { selection, doc } = view.current!.state;
    const { $from, from, to } = selection;
    const kind = schema.marks.link;
    const found =
      kind.isInSet($from.marks()) ??
      ($from.nodeAfter && kind.isInSet($from.nodeAfter.marks));
    if (!found || doc.resolve(to).parent !== $from.parent)
      return { from, to, value: "" };
    let start = from,
      end = to,
      at = $from.start();
    const pieces: { from: number; to: number; same: boolean }[] = [];
    $from.parent.forEach((child) => {
      pieces.push({
        from: at,
        to: at + child.nodeSize,
        same: !!found.isInSet(child.marks),
      });
      at += child.nodeSize;
    });
    for (const p of pieces)
      if (p.same && p.from <= end && p.to >= start) {
        start = Math.min(start, p.from);
        end = Math.max(end, p.to);
      }
    return { from: start, to: end, value: found.attrs.value as string };
  }
  function openLink() {
    mark(false);
    setLink(linkAt().value.replace(/^mailto:/, ""));
    requestAnimationFrame(() => linkField.current?.select());
  }
  function closeLink() {
    setLink(undefined);
    view.current?.focus();
  }
  function applyLink(remove = false) {
    const v = view.current!;
    const { from, to } = linkAt();
    const value = remove ? undefined : mailLink(link ?? "");
    if (!remove && !value) {
      mark(true);
      linkField.current?.focus();
      return;
    }
    const tx = v.state.tr;
    if (!value) tx.removeMark(from, to, schema.marks.link);
    else {
      const text = from === to ? link!.trim() : "";
      if (text) tx.insertText(text, from);
      tx.removeMark(from, to + text.length, schema.marks.link);
      tx.addMark(from, to + text.length, schema.marks.link.create({ value }));
      tx.setSelection(TextSelection.create(tx.doc, to + text.length));
      tx.removeStoredMark(schema.marks.link);
    }
    v.dispatch(tx);
    closeLink();
  }
  function setShape(next: Shape) {
    const v = view.current!;
    shape(next)(v.state, v.dispatch);
    v.focus();
  }
  function format(name?: Format, value?: string) {
    const v = view.current!;
    const { from, to, empty } = v.state.selection;
    const tx = v.state.tr;
    for (const key of name ? [name] : [...formats, ...marks]) {
      const mark = schema.marks[key];
      if (empty) tx.removeStoredMark(mark);
      else tx.removeMark(from, to, mark);
      if (value) {
        if (empty) tx.addStoredMark(mark.create({ value }));
        else tx.addMark(from, to, mark.create({ value }));
      }
    }
    if (!name) {
      tx.removeMark(from, to, schema.marks.link);
      v.dispatch(tx);
      shape(null)(v.state, v.dispatch);
      v.focus();
      return;
    }
    v.dispatch(tx);
    v.focus();
  }
  useImperativeHandle(
    ref,
    () => ({
      focus: () => view.current?.focus(),
      selection: () => {
        const v = view.current;
        if (!v || v.state.selection.empty) return;
        const { from, to } = v.state.selection;
        const snapshot = v.state.doc;
        const text = snapshot.textBetween(from, to, "\n");
        if (!text.trim()) return;
        return {
          text,
          apply: (next) => {
            if (v.isDestroyed || v.state.doc !== snapshot) return false;
            const tx = v.state.tr;
            if (next.includes("\n"))
              tx.replaceRange(
                from,
                to,
                Slice.maxOpen(doc(plain(next)).content),
              );
            else tx.insertText(next, from, to);
            v.dispatch(tx.scrollIntoView());
            v.focus();
            return true;
          },
        };
      },
      picture: addPictures,
      replace: (text) => {
        const v = view.current!;
        // New words do not take the pictures away. They wait below.
        const kept: Run[][] = content(v.state.doc)
          .lines.flat()
          .filter((r) => r.image)
          .map((r) => [{ text: "", image: r.image, width: r.width }]);
        const tx = v.state.tr.replaceWith(
          0,
          v.state.doc.content.size,
          doc([...plain(text), ...kept]).content,
        );
        v.dispatch(
          tx.setSelection(TextSelection.atEnd(tx.doc)).scrollIntoView(),
        );
        v.focus();
      },
      insert: (text) => {
        const v = view.current;
        if (!v || !text.trim()) return;
        const { state } = v;
        const { from, to } = state.selection;
        const before = state.doc.textBetween(Math.max(0, from - 1), from);
        const after = state.doc.textBetween(
          to,
          Math.min(state.doc.content.size, to + 1),
        );
        const prefix =
          before && !/\s$/.test(before) && !/^[,.;:!?]/.test(text) ? " " : "";
        const suffix = after && !/^[\s,.;:!?]/.test(after) ? " " : "";
        v.dispatch(
          state.tr
            .insertText(prefix + text.trim() + suffix, from, to)
            .scrollIntoView(),
        );
        v.focus();
      },
      append: (text) => {
        const v = view.current!;
        const { state } = v;
        const blocks = doc(plain((state.doc.textContent ? "\n" : "") + text));
        const tx = state.doc.textContent
          ? state.tr.insert(state.doc.content.size, blocks.content)
          : state.tr.replaceWith(0, state.doc.content.size, blocks.content);
        v.dispatch(
          tx.setSelection(TextSelection.atEnd(tx.doc)).scrollIntoView(),
        );
        v.focus();
      },
    }),
    [],
  );
  async function addPictures(files: File[]) {
    refuse(false);
    try {
      const now = view.current!;
      const there = content(now.state.doc)
        .lines.flat()
        .flatMap((r) => r.image ?? []);
      let left =
        imageLimits.all - there.reduce((n, picture) => n + picture.length, 0);
      if (there.length + files.length > imageLimits.count) throw Error("size");
      const nodes: Node[] = [];
      for (const file of files) {
        if (file.size > 30 * 1024 * 1024) throw Error("size");
        const { data, width } = await shrink(file, {
          max: 1400,
          limit: Math.min(imageLimits.each, left),
        });
        left -= data.length;
        nodes.push(
          schema.node("image", {
            data,
            width: Math.max(8, Math.min(width, imageWidths.medium)),
          }),
        );
      }
      const v = view.current;
      if (!v || v.isDestroyed) return false;
      const tx = v.state.tr;
      for (const node of nodes) tx.replaceSelectionWith(node, false);
      v.dispatch(tx.scrollIntoView());
      v.focus();
      return true;
    } catch {
      refuse(true);
      return false;
    }
  }
  function resize(width?: number) {
    const v = view.current!;
    const node = chosen && v.state.doc.nodeAt(chosen.at);
    if (node?.type !== schema.nodes.image) return;
    const tx = v.state.tr;
    if (width) {
      tx.setNodeMarkup(chosen!.at, undefined, { ...node.attrs, width });
      tx.setSelection(NodeSelection.create(tx.doc, chosen!.at));
    } else tx.delete(chosen!.at, chosen!.at + 1);
    v.dispatch(tx);
    v.focus();
  }
  const openLinkRef = useRef(openLink);
  openLinkRef.current = openLink;
  useLayoutEffect(() => {
    const label = tr("Message", "Mensaje");
    const v = new EditorView(host.current!, {
      state: EditorState.create({
        doc: doc(value.lines ?? plain(value.body)),
        plugins: [
          history(),
          keymap({
            "Mod-b": toggleMark(schema.marks.bold),
            "Mod-i": toggleMark(schema.marks.italic),
            "Mod-u": toggleMark(schema.marks.underline),
            "Mod-z": undo,
            "Shift-Mod-z": redo,
            "Mod-y": redo,
            "Mod-k": () => {
              openLinkRef.current();
              return true;
            },
            Enter: chainCommands(leave(true), split),
            "Shift-Enter": chainCommands(leave(true), split),
            Backspace: leave(false),
          }),
          keymap(baseKeymap),
        ],
      }),
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        spellcheck: "false",
        "data-hint": tr("Write your message…", "Escribe tu mensaje…"),
      },
      // A dash, an asterisk or "1." and a space start a list.
      handleTextInput(v, from, to, text) {
        const { $from } = v.state.selection;
        const start = $from.parent.textBetween(0, $from.parentOffset);
        const list = /^[-*•]$/.test(start)
          ? "bullet"
          : start === "1."
            ? "number"
            : undefined;
        if (text !== " " || from !== to || !list || $from.parent.attrs.list)
          return false;
        const at = $from.before();
        v.dispatch(
          v.state.tr
            .delete($from.start(), from)
            .setNodeMarkup(at, undefined, { ...$from.parent.attrs, list }),
        );
        return true;
      },
      handleDOMEvents: {
        paste(v, e) {
          e.preventDefault();
          const text = e.clipboardData?.getData("text/plain");
          const html = e.clipboardData?.getData("text/html");
          let lines: Run[][] = [];
          try {
            if (html && (!text || html.length <= pasteLimit))
              lines = pastedLines(html);
          } catch {
            /* Too tangled to follow. The plain copy has all the words. */
          }
          const runs = lines.flat();
          if (
            runs.length &&
            runs.length < 3000 &&
            lines.length < 2500 &&
            (!text || runs.some((run) => Object.keys(run).length > 1))
          ) {
            const pasted = doc(lines).content;
            const { $from, from, to } = v.state.selection;
            const tx = v.state.tr;
            if (!$from.parent.content.size && from === to)
              tx.replaceWith($from.before(), $from.after(), pasted);
            else tx.replaceSelection(Slice.maxOpen(pasted));
            v.dispatch(tx.scrollIntoView());
            return true;
          }
          const words =
            text ||
            lines.map((l) => l.map((run) => run.text).join("")).join("\n");
          if (words) v.pasteText(words);
          return true;
        },
        drop(_, e) {
          e.preventDefault();
          return true;
        },
      },
      dispatchTransaction(tx) {
        const state = v.state.apply(tx);
        v.updateState(state);
        if (tx.docChanged) latest.current(content(state.doc));
        const { from, to, $from, empty } = state.selection;
        const held =
          state.selection instanceof NodeSelection &&
          state.selection.node.type === schema.nodes.image
            ? state.selection.node
            : undefined;
        choose(held && { at: from, width: held.attrs.width });
        let active = state.storedMarks ?? $from.marks();
        if (!empty) {
          let found = false;
          state.doc.nodesBetween(from, to, (node) => {
            if (node.isText && !found) {
              active = node.marks;
              found = true;
            }
            return !found;
          });
        }
        const attrs: Partial<Record<Format, string>> = {};
        for (const key of formats) {
          const mark = schema.marks[key].isInSet(active);
          if (mark) attrs[key] = mark.attrs.value;
        }
        select(attrs);
        const now = $from.parent.attrs;
        reshape(
          Object.fromEntries(shapes.map((k) => [k, now[k] ?? undefined])),
        );
        set(
          marks.filter((m) =>
            empty
              ? schema.marks[m].isInSet(state.storedMarks ?? $from.marks())
              : state.doc.rangeHasMark(from, to, schema.marks[m]),
          ),
        );
      },
    });
    view.current = v;
    return () => v.destroy();
  }, []);
  const pressedLink = link !== undefined && !!linkAt().value;
  return (
    <>
      <div
        className="formatTools"
        role="group"
        aria-label={tr("Message tools", "Herramientas del mensaje")}
      >
        {!attach && (
          <>
            {formats.map((name, i) => (
              <select
                key={name}
                className={"formatChoice " + name}
                aria-label={
                  [
                    tr("Font", "Fuente"),
                    tr("Size", "Tamaño"),
                    tr("Text color", "Color del texto"),
                  ][i]
                }
                value={selected[name] ?? ""}
                onChange={(e) => format(name, e.target.value)}
              >
                <option value="">
                  {[tr("Font", "Fuente"), tr("Size", "Tamaño"), "Color"][i]}
                </option>
                {choices[name].map((v, j) => (
                  <option key={v} value={v}>
                    {name === "color"
                      ? [
                          tr("Ink", "Tinta"),
                          tr("Blue", "Azul"),
                          tr("Green", "Verde"),
                          tr("Purple", "Morado"),
                          tr("Red", "Rojo"),
                          tr("Brown", "Marrón"),
                        ][j]
                      : v}
                  </option>
                ))}
              </select>
            ))}
            <i />
          </>
        )}
        {marks.map((m, i) => {
          const Svg = [Bold, Italic, Underline][i];
          return (
            <IconButton
              type="button"
              key={m}
              label={
                [
                  tr("Bold", "Negrita"),
                  tr("Italic", "Cursiva"),
                  tr("Underline", "Subrayado"),
                ][i]
              }
              aria-pressed={pressed.includes(m)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const v = view.current!;
                toggleMark(schema.marks[m])(v.state, v.dispatch);
                v.focus();
              }}
            >
              <Svg />
            </IconButton>
          );
        })}
        <i />
        {!attach && (
          <>
            {(
              [
                [List, tr("Bulleted list", "Viñetas"), { list: "bullet" }],
                [
                  ListOrdered,
                  tr("Numbered list", "Lista numerada"),
                  { list: "number" },
                ],
                [
                  AlignCenter,
                  tr("Center text", "Centrar texto"),
                  { align: "center" },
                ],
                [
                  AlignRight,
                  tr("Align right", "Alinear a la derecha"),
                  { align: "right" },
                ],
                [TextQuote, tr("Quote", "Cita"), { quote: true }],
              ] as const
            ).map(([Svg, label, next]) => {
              const key = Object.keys(next)[0] as keyof Shape;
              return (
                <IconButton
                  type="button"
                  key={label}
                  label={label}
                  aria-pressed={form[key] === (next as Shape)[key]}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShape(next)}
                >
                  <Svg />
                </IconButton>
              );
            })}
            <IconButton
              type="button"
              label={tr("Link", "Enlace")}
              aria-expanded={link !== undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (link === undefined ? openLink() : closeLink())}
            >
              <Link2 />
            </IconButton>
            <IconButton
              type="button"
              label={tr("Picture in the text", "Imagen en el texto")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pictures.current?.click()}
            >
              <ImagePlus />
            </IconButton>
            <input
              ref={pictures}
              type="file"
              hidden
              multiple
              accept="image/png,image/jpeg,image/webp,image/bmp"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (files.length) void addPictures(files);
              }}
            />
            <i />
            <IconButton
              type="button"
              label={tr("Clear formatting", "Quitar formato")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format()}
            >
              <RemoveFormatting />
            </IconButton>
            <IconButton
              type="button"
              label={tr("Undo", "Deshacer")}
              onClick={() => {
                const v = view.current!;
                undo(v.state, v.dispatch);
                v.focus();
              }}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              type="button"
              label={tr("Redo", "Rehacer")}
              onClick={() => {
                const v = view.current!;
                redo(v.state, v.dispatch);
                v.focus();
              }}
            >
              <Redo2 />
            </IconButton>
          </>
        )}
        {attach && (
          <>
            <IconButton
              label={tr("Attach files", "Adjuntar archivos")}
              onClick={() => attach(false)}
            >
              <Paperclip />
            </IconButton>
            <IconButton
              label={tr("Insert image", "Insertar imagen")}
              onClick={() => attach(true)}
            >
              <ImagePlus />
            </IconButton>
          </>
        )}
        {tools}
      </div>
      {link !== undefined && (
        <div className="linkBar">
          <input
            ref={linkField}
            type="text"
            inputMode="url"
            spellCheck={false}
            aria-label={tr("Link address", "Dirección del enlace")}
            aria-invalid={wrong}
            placeholder={tr(
              "Web page or email address",
              "Página web o dirección de correo",
            )}
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              mark(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeLink();
              }
            }}
          />
          <button type="button" className="primary" onClick={() => applyLink()}>
            {tr("Apply", "Aplicar")}
          </button>
          {pressedLink && (
            <button type="button" onClick={() => applyLink(true)}>
              {tr("Remove link", "Quitar enlace")}
            </button>
          )}
          {wrong && (
            <small role="alert">
              {tr("Check the address.", "Revisa la dirección.")}
            </small>
          )}
        </div>
      )}
      {chosen && (
        <div
          className="pictureBar"
          role="group"
          aria-label={tr("Size of the picture", "Tamaño de la imagen")}
          onMouseDown={(e) => e.preventDefault()}
        >
          {(
            [
              ["small", tr("Small", "Pequeña")],
              ["medium", tr("Medium", "Mediana")],
              ["large", tr("Large", "Grande")],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={chosen.width === imageWidths[key]}
              onClick={() => resize(imageWidths[key])}
            >
              {label}
            </button>
          ))}
          <button type="button" onClick={() => resize()}>
            {tr("Remove picture", "Quitar imagen")}
          </button>
        </div>
      )}
      {refused && (
        <small className="pictureRefused" role="alert">
          {tr(
            "That picture does not fit in the text. You can attach it instead.",
            "Esa imagen no cabe en el texto. Puedes adjuntarla.",
          )}
        </small>
      )}
      {children}
      <div className="writing" ref={host} />
    </>
  );
}
