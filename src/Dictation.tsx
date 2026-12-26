import { useEffect, useRef, useState } from "react";
import { Mic, Square, Check, X, Download } from "lucide-react";
import { IconButton } from "./ui";
import { useAi } from "./AiSession";
import { InlineDictation } from "./InlineDictation";
import { nativeHeaders } from "./launch";
import { WhisperDialog } from "./WhisperDialog";
import type { Availability } from "./assistant";
type Recognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type Config = { langs: string[]; processLocally: true };
type Engine = {
  new (): Recognition;
  available?: (options: Config) => Promise<Availability>;
  install?: (options: Config) => Promise<boolean>;
};
type Props = {
  tr: (a: string, b: string) => string;
  insert: (text: string) => void;
  label?: string;
  onActive?: (active: boolean) => void;
};
export function Dictation({ tr, insert, label, onActive }: Props) {
  const [open, show] = useState(false);
  const { profile } = useAi();
  const title = label ?? tr("Dictate", "Dictar");
  if (
    nativeHeaders["x-iclare-launch"] &&
    (/Windows/i.test(navigator.userAgent) ||
      profile?.nativeVoice ||
      (profile?.voice && profile.voice !== "local"))
  )
    return (
      <InlineDictation
        tr={tr}
        insert={insert}
        label={title}
        onActive={onActive}
      />
    );
  return (
    <>
      <IconButton label={title} onClick={() => show(true)}>
        <Mic />
      </IconButton>
      {open &&
        (profile && profile.voice !== "local" ? (
          <WhisperDialog tr={tr} insert={insert} close={() => show(false)} />
        ) : (
          <VoicePanel tr={tr} insert={insert} close={() => show(false)} />
        ))}
    </>
  );
}
function VoicePanel({ tr, insert, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<Recognition | null>(null);
  const [lang, choose] = useState(tr("en-US", "es-ES"));
  const [status, statusTo] = useState<
    | Availability
    | "checking"
    | "listening"
    | "installing"
    | "denied"
    | "failed"
    | "empty"
  >("checking");
  const [text, write] = useState("");
  const env = window as Window & {
    SpeechRecognition?: Engine;
    webkitSpeechRecognition?: Engine;
  };
  const engine = env.SpeechRecognition ?? env.webkitSpeechRecognition;
  const config: Config = { langs: [lang], processLocally: true };
  const listening = status === "listening";
  function abort() {
    const old = active.current;
    active.current = null;
    old?.abort();
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const hidden = () => {
      if (document.hidden && active.current) {
        abort();
        statusTo("available");
      }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      abort();
      el.close();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  useEffect(() => {
    let live = true;
    statusTo("checking");
    async function check() {
      try {
        if (!engine?.available || !("processLocally" in new engine()))
          throw Error("offline speech unavailable");
        const answer = await engine.available(config);
        if (live)
          statusTo(
            answer === "downloadable" && !engine.install
              ? "unavailable"
              : answer,
          );
      } catch {
        if (live) statusTo("unavailable");
      }
    }
    void check();
    return () => {
      live = false;
    };
  }, [lang]);
  async function install() {
    try {
      statusTo("installing");
      statusTo((await engine?.install?.(config)) ? "available" : "unavailable");
    } catch {
      statusTo("unavailable");
    }
  }
  function start() {
    if (!engine) return;
    try {
      const instance = new engine();
      instance.processLocally = true;
      if (instance.processLocally !== true) throw Error("local mode required");
      instance.lang = lang;
      instance.continuous = true;
      instance.interimResults = true;
      const base = text.trim();
      let transcript = "";
      active.current = instance;
      instance.onresult = (e) => {
        if (active.current !== instance) return;
        transcript = Array.from(e.results, (r) => r[0].transcript.trim()).join(
          " ",
        );
        write([base, transcript].filter(Boolean).join(" "));
      };
      instance.onerror = (e) => {
        if (active.current !== instance) return;
        active.current = null;
        statusTo(
          e.error === "not-allowed"
            ? "denied"
            : e.error === "no-speech"
              ? "empty"
              : e.error === "language-not-supported"
                ? "unavailable"
                : "failed",
        );
      };
      instance.onend = () => {
        if (active.current !== instance) return;
        active.current = null;
        statusTo(transcript ? "available" : "empty");
      };
      statusTo("listening");
      instance.start();
    } catch {
      abort();
      statusTo("failed");
    }
  }
  const message = {
    unavailable: tr(
      "Local dictation isn’t available here. You can use your keyboard’s dictation in the field below, or type.",
      "Este navegador no ofrece dictado local. Puedes usar el dictado de tu teclado en el campo inferior o escribir.",
    ),
    available: tr(
      "Your browser processes speech on this device. Review the transcript before inserting it.",
      "Tu navegador procesa la voz en este dispositivo. Revisa el texto antes de insertarlo.",
    ),
    checking: tr(
      "Checking local speech support…",
      "Comprobando el dictado local…",
    ),
    downloading: tr(
      "Language pack downloading. Reopen when it finishes.",
      "Descargando idioma. Vuelve a abrir cuando termine.",
    ),
    installing: tr("Installing language pack…", "Instalando idioma…"),
    downloadable: tr(
      "Install this language in your browser to dictate offline.",
      "Instala este idioma en el navegador para dictar sin conexión.",
    ),
    listening: tr(
      "Listening on this device…",
      "Escuchando en este dispositivo…",
    ),
    denied: tr(
      "Microphone permission denied. Check your browser settings.",
      "Micrófono bloqueado. Revisa los permisos del navegador.",
    ),
    failed: tr(
      "Couldn’t start local dictation. Check your microphone or try another language.",
      "No se pudo dictar. Revisa el micrófono o prueba otro idioma.",
    ),
    empty: tr(
      "No speech detected. Try again.",
      "No se detectó voz. Vuelve a intentarlo.",
    ),
  }[status];
  return (
    <dialog
      ref={dialog}
      className="voicePanel"
      aria-label={tr("Voice dictation", "Dictado por voz")}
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
          <Mic />
          <h2>{tr("Voice dictation", "Dictado por voz")}</h2>
          <IconButton
            label={tr("Close dictation", "Cerrar dictado")}
            onClick={close}
          >
            <X />
          </IconButton>
        </div>
        <select
          aria-label={tr("Dictation language", "Idioma del dictado")}
          value={lang}
          disabled={listening || status === "installing"}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="es-ES">Español (ES)</option>
          <option value="es-MX">Español (MX)</option>
          <option value="en-US">English (US)</option>
        </select>
        <p role="status">{message}</p>
        <textarea
          rows={4}
          value={text}
          readOnly={listening}
          aria-label={tr("Transcript", "Transcripción")}
          placeholder={tr(
            "Your words will appear here…",
            "Aquí aparecerá el texto…",
          )}
          onChange={(e) => write(e.target.value)}
        />
        <div className="voiceActions">
          {listening ? (
            <button
              className="stopVoice"
              onClick={() => active.current?.stop()}
            >
              <Square />
              {tr("Stop", "Detener")}
            </button>
          ) : status === "downloadable" ? (
            <button onClick={install}>
              <Download />
              {tr("Install language", "Instalar idioma")}
            </button>
          ) : (
            ["available", "empty", "failed", "denied"].includes(status) && (
              <button onClick={start}>
                <Mic />
                {tr("Start dictation", "Iniciar dictado")}
              </button>
            )
          )}
          <button
            className="primary"
            disabled={listening || !text.trim()}
            onClick={() => {
              insert(text.trim());
              close();
            }}
          >
            <Check />
            {tr("Insert text", "Insertar texto")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
