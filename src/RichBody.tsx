import {
  useLayoutEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from "react";
import { Schema, Slice, type Node } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo } from "prosemirror-history";
import { Bold, Italic, Underline, Paperclip, ImagePlus } from "lucide-react";
import {
  choices,
  formats,
  plainLines as plain,
  type Format,
} from "./mail-format";
import { Undo2, Redo2, RemoveFormatting } from "lucide-react";
import { IconButton } from "./ui";
import type { Run, Content } from "./core";
import "prosemirror-view/style/prosemirror.css";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: {
      content: "text*",
      toDOM: () => ["div", 0],
      parseDOM: [{ tag: "div" }],
    },
    text: {},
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
  },
});
const marks = ["bold", "italic", "underline"] as const;
function doc(lines: Run[][]) {
  return schema.node(
    "doc",
    null,
    lines.map((line) =>
      schema.node(
        "paragraph",
        null,
        line.map((run) =>
          schema.text(run.text, [
            ...marks.filter((m) => run[m]).map((m) => schema.marks[m].create()),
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
      const run: Run = { text: child.text! };
      for (const m of marks)
        if (schema.marks[m].isInSet(child.marks)) run[m] = true;
      for (const m of formats) {
        const mark = schema.marks[m].isInSet(child.marks);
        if (mark) run[m] = mark.attrs.value;
      }
      line.push(run);
    });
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
      replace: (text) => {
        const v = view.current!;
        const tx = v.state.tr.replaceWith(
          0,
          v.state.doc.content.size,
          doc(plain(text)).content,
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
            "Shift-Enter": baseKeymap.Enter,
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
      handleDOMEvents: {
        paste(v, e) {
          e.preventDefault();
          const text = e.clipboardData?.getData("text/plain");
          if (text) v.pasteText(text);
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
      {children}
      <div className="writing" ref={host} />
    </>
  );
}
