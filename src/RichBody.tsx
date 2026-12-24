import {
  useLayoutEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from "react";
import { Schema, type Node } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, undo, redo } from "prosemirror-history";
import { Bold, Italic, Underline, Paperclip, ImagePlus } from "lucide-react";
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
    bold: { toDOM: () => ["strong", 0], parseDOM: [{ tag: "strong" }] },
    italic: { toDOM: () => ["em", 0], parseDOM: [{ tag: "em" }] },
    underline: { toDOM: () => ["u", 0], parseDOM: [{ tag: "u" }] },
  },
});
const marks = ["bold", "italic", "underline"] as const;
const plain = (text: string) =>
  text.split(/\r?\n/).map((text) => (text ? [{ text }] : []));
function doc(lines: Run[][]) {
  return schema.node(
    "doc",
    null,
    lines.map((line) =>
      schema.node(
        "paragraph",
        null,
        line.map((run) =>
          schema.text(
            run.text,
            marks.filter((m) => run[m]).map((m) => schema.marks[m].create()),
          ),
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
      line.push(run);
    });
    lines.push(line);
  });
  return { lines, body: node.textBetween(0, node.content.size, "\n") };
}
export type Writing = {
  replace: (text: string) => void;
  focus: () => void;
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
  attach: (inline: boolean) => void;
  tools: ReactNode;
  children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(update);
  latest.current = update;
  const [pressed, set] = useState<string[]>([]);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => view.current?.focus(),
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
        {marks.map((m, i) => {
          const Svg = [Bold, Italic, Underline][i];
          return (
            <IconButton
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
        {tools}
      </div>
      {children}
      <div className="writing" ref={host} />
    </>
  );
}
