import { useRef, useEffect, useState } from "react";
import { audioTypes, maxAudio } from "./ai-contract";
import { useAi, errorText, type Tr } from "./AiSession";
import { SymbolIcon as I, Brand } from "./Icons";
import { IconButton } from "./ui";

export function WhisperDialog({
  tr,
  insert,
  close,
}: {
  tr: Tr;
  insert: (s: string) => void;
  close: () => void;
}) {
  const { profile, invoke } = useAi();
  const dialog = useRef<HTMLDialogElement>(null);
  const recording = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const live = useRef(false);
  const [lang, language] = useState(tr("en", "es"));
  const [audio, set] = useState<Blob>();
  const [url, src] = useState("");
  const [text, write] = useState<string>();
  const [status, phase] = useState<"idle" | "asking" | "recording" | "sending">(
    "idle",
  );
  const [issue, warn] = useState("");
  const busy = status !== "idle";
  const model = profile?.voice;
  const invalid = tr(
    "Choose MP3, WAV, M4A, WebM or Ogg up to 8 MB.",
    "Usa MP3, WAV, M4A, WebM u Ogg de hasta 8 MB.",
  );
  function stop() {
    clearTimeout(timer.current);
    const recorder = recording.current;
    if (recorder?.state === "recording") recorder.stop();
    recorder?.stream.getTracks().forEach((t) => t.stop());
  }
  useEffect(() => {
    live.current = true;
    const el = dialog.current!;
    el.showModal();
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      live.current = false;
      controller.current?.abort();
      stop();
      el.close();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  useEffect(() => {
    const url = audio ? URL.createObjectURL(audio) : "";
    src(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [audio]);
  function useClip(blob: Blob) {
    const mime = blob.type.split(";")[0];
    if (
      !blob.size ||
      blob.size > maxAudio ||
      !Object.hasOwn(audioTypes, mime)
    ) {
      warn(invalid);
      set(undefined);
      return;
    }
    warn("");
    set(blob.slice(0, blob.size, mime));
  }
  async function record() {
    phase("asking");
    warn("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current || document.hidden) {
        stream.getTracks().forEach((t) => t.stop());
        if (live.current) phase("idle");
        return;
      }
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((m) => MediaRecorder.isTypeSupported(m));
      if (!mimeType) throw Error();
      const recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 64000,
      });
      recording.current = recorder;
      const data: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = (e) => {
        size += e.data.size;
        data.push(e.data);
        if (size > maxAudio) stop();
      };
      recorder.onstop = () => {
        stop();
        recording.current = null;
        if (live.current) {
          phase("idle");
          useClip(new Blob(data, { type: mimeType }));
        }
      };
      recorder.onerror = () => {
        stop();
        if (live.current) {
          phase("idle");
          warn(invalid);
        }
      };
      recorder.start(1000);
      phase("recording");
      timer.current = window.setTimeout(stop, 120000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (live.current) {
        phase("idle");
        warn(
          tr(
            "Microphone unavailable. Allow access or choose an audio file.",
            "Micrófono no disponible. Permite el acceso o elige un archivo de audio.",
          ),
        );
      }
    }
  }
  async function submit() {
    if (!audio || busy) return;
    phase("sending");
    warn("");
    const c = new AbortController();
    controller.current = c;
    try {
      const words = await invoke("transcribe", audio, c.signal, lang);
      if (live.current) {
        write(words);
        set(undefined);
      }
    } catch (e) {
      if (live.current) warn(errorText(e, tr));
    } finally {
      if (live.current) phase("idle");
    }
  }
  return (
    <dialog
      ref={dialog}
      className="voicePanel remoteVoice"
      aria-label={tr("Cloud dictation", "Dictado en la nube")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")
          e.preventDefault();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) close();
      }}
    >
      <div>
        <div className="line">
          <Brand id="voice" />
          <h2>{model === "whisper-1" ? "Whisper" : "GPT Transcribe"}</h2>
          <IconButton
            label={tr("Close dictation", "Cerrar dictado")}
            onClick={close}
          >
            <I name="x" />
          </IconButton>
        </div>
        {text === undefined ? (
          <>
            <select
              aria-label={tr("Audio language", "Idioma del audio")}
              value={lang}
              disabled={busy}
              onChange={(e) => language(e.target.value)}
            >
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
            <p>
              {tr(
                "Record up to two minutes or select an audio file. Review it here before sending it to OpenAI.",
                "Graba hasta dos minutos o elige un archivo de audio. Revísalo aquí antes de enviarlo a OpenAI.",
              )}
            </p>
          </>
        ) : (
          <p>
            {tr(
              "Review and edit your transcript before inserting it.",
              "Revisa y edita la transcripción antes de insertarla.",
            )}
          </p>
        )}
        <input
          type="file"
          hidden
          ref={input}
          accept={Object.keys(audioTypes).join(",")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) useClip(file);
            e.target.value = "";
          }}
        />
        {!audio && text === undefined && (
          <div className="voiceActions">
            {status === "recording" ? (
              <button className="stopVoice" onClick={stop}>
                <I name="player-stop" />
                {tr("Stop recording", "Detener grabación")}
              </button>
            ) : (
              <button disabled={busy} onClick={record}>
                <I name="microphone" />
                {status === "asking"
                  ? tr("Waiting…", "Esperando…")
                  : tr("Record", "Grabar")}
              </button>
            )}
            <button disabled={busy} onClick={() => input.current?.click()}>
              <I name="file-music" />
              {tr("Choose audio", "Elegir audio")}
            </button>
          </div>
        )}
        {audio && (
          <>
            {url && <audio controls src={url} />}
            <p>
              {tr(
                "Only this clip and its language go to OpenAI. Your API account will be billed.",
                "Solo se enviarán este audio y su idioma a OpenAI. El coste se cargará a tu cuenta API.",
              )}
            </p>
            <div className="voiceActions">
              <button
                disabled={busy}
                onClick={() => {
                  set(undefined);
                  warn("");
                }}
              >
                <I name="trash" />
                {tr("Discard", "Descartar")}
              </button>
              <button className="primary" disabled={busy} onClick={submit}>
                <I name="cloud-upload" />
                {busy
                  ? tr("Transcribing…", "Transcribiendo…")
                  : tr("Send and transcribe", "Enviar y transcribir")}
              </button>
            </div>
          </>
        )}
        {issue && <p role="alert">{issue}</p>}
        {text !== undefined && (
          <>
            <textarea
              rows={5}
              aria-label={tr("Transcript", "Transcripción")}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            <div className="voiceActions">
              <button
                className="primary"
                disabled={!text.trim()}
                onClick={() => {
                  insert(text.trim());
                  close();
                }}
              >
                <I name="check" />
                {tr("Insert text", "Insertar texto")}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
