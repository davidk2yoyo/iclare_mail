import { Paperclip, X } from "lucide-react";
import { IconButton } from "./ui";
import type { Content, LocalFile } from "./core";
type Tr = (a: string, b: string) => string;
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
        {value.lines
          ? value.lines.map((line, i) => (
              <div key={i}>
                {line.length === 0 ? (
                  <br />
                ) : (
                  line.map((run, j) => (
                    <span
                      key={j}
                      style={{
                        fontWeight: run.bold ? 700 : undefined,
                        fontStyle: run.italic ? "italic" : undefined,
                        textDecoration: run.underline ? "underline" : undefined,
                      }}
                    >
                      {run.text}
                    </span>
                  ))
                )}
              </div>
            ))
          : value.body}
      </div>
      <Files files={value.files} tr={tr} />
      <SignatureBlock signature={value.signature} />
    </>
  );
}
