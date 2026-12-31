// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { Panel } from "./FolderPicker";
import type { Tr } from "./AiSession";

export function AttachmentImage({
  file,
  close,
  tr,
  save,
}: {
  file: { blob: Blob; name: string };
  close: () => void;
  tr: Tr;
  save: () => void;
}) {
  const [url, show] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file.blob);
    show(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return (
    <Panel cls="attachmentImage" title={file.name} close={close}>
      {url && <img src={url} alt={file.name} />}
      <button type="button" className="outline" onClick={save}>
        {tr("Download image", "Descargar imagen")}
      </button>
    </Panel>
  );
}
