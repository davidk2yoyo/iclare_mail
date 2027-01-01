import { groupLines, runStyle } from "./mail-format";
import { Fragment } from "react";
import { Paperclip, X } from "lucide-react";
import { IconButton } from "./ui";
import type { Content, LocalFile } from "./core";
import type { Run } from "./core";
import { pictureUrl } from "./signature-pictures";
type Tr = (a: string, b: string) => string;
function Line({ line }: { line: Run[] }) {
  if (!line.some((run) => run.text || run.image)) return <br />;
  return line.map((run, j) =>
    run.image ? (
      <img
        key={j}
        className="bodyPicture"
        src={pictureUrl(run.image)}
        width={run.width}
        alt=""
      />
    ) : run.link ? (
      <a key={j} href={run.link} target="_blank" rel="noreferrer">
        <span style={runStyle(run)}>{run.text}</span>
      </a>
    ) : (
      <span key={j} style={runStyle(run)}>
        {run.text}
      </span>
    ),
  );
}
/** The same lists, quotes and alignment as the message that leaves. */
function Lines({ lines }: { lines: Run[][] }) {
  return groupLines(lines).map((group, i) => {
    const Item = group.list ? "li" : "div";
    const items = group.lines.map((line, j) => (
      <Item key={j} style={{ textAlign: line[0]?.align }}>
        <Line line={line} />
      </Item>
    ));
    const List = group.list === "number" ? "ol" : "ul";
    const body = group.list ? <List>{items}</List> : items;
    return group.quote ? (
      <blockquote key={i}>{body}</blockquote>
    ) : (
      <Fragment key={i}>{body}</Fragment>
    );
  });
}
export function SignatureBlock({
  signature,
}: {
  signature: Content["signature"];
}) {
  if (!signature) return null;
  const [name, ...lines] = signature.text.split("\n");
  return (
    <div className="signatureBlock">
      {signature.logo.startsWith("data:image/png;base64,") && (
        <img src={signature.logo} alt="" />
      )}
      <span>
        <strong>{name}</strong>
        {lines.length > 0 && "\n" + lines.join("\n")}
      </span>
    </div>
  );
}
export function Files({
  files,
  remove,
  tr,
}: {
  files?: LocalFile[];
  remove?: (id: string) => void;
  tr: Tr;
}) {
  if (!files?.length) return null;
  return (
    <div className="localFiles">
      {files.map((f) => (
        <div key={f.id} className={f.inline ? "embedded" : ""}>
          {f.inline && /^data:image\/(png|jpeg|webp);base64,/.test(f.url) && (
            <img alt={f.name} src={f.url} />
          )}
          <div>
            <a
              href={
                /^data:(application\/pdf|text\/plain|image\/(png|jpeg|webp));base64,/.test(
                  f.url,
                )
                  ? f.url
                  : undefined
              }
              download={f.name}
            >
              <Paperclip />
              <span>{f.name}</span>
              <small>{Math.ceil(f.size / 1024)} KB</small>
            </a>
            {remove && (
              <IconButton
                label={tr("Remove ", "Quitar ") + f.name}
                onClick={() => remove(f.id)}
              >
                <X />
              </IconButton>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
export function MessageBody({ value, tr }: { value: Content; tr: Tr }) {
  return (
    <>
      <div className="body">
        {value.lines ? <Lines lines={value.lines} /> : value.body}
      </div>
      <Files files={value.files} tr={tr} />
      <SignatureBlock signature={value.signature} />
    </>
  );
}
