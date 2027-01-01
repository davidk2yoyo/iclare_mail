import { AiCheck } from "./AiCheck";
import { useEffect, useState, type ReactNode } from "react";
import { Brand, SymbolIcon as I } from "./Icons";
import {
  defaults,
  models,
  names,
  providers,
  voices,
  isProvider,
  type ProviderId,
  type Preferences,
} from "./ai-contract";
import {
  useAi,
  cloudModels,
  localModels,
  errorText,
  type Tr,
} from "./AiSession";
import { ClaraConnect } from "./ClaraConnect";
import { ClaraTools } from "./ClaraTools";
import { ClaraSettings, aiReach, claraAuto } from "./ClaraSettings";
import { request, type Account, type Status } from "./MailConnections";
import "./ai-center.css";
/** Sections that only exist in the installed app. */
export type AiPart = "clara" | "tools" | "connect";
const links = {
  nebius: "https://tokenfactory.nebius.com/project/api-keys",
  ollama: "https://ollama.com/settings/keys",
  ollamaLocal: "https://ollama.com/download",
  openai: "https://platform.openai.com/api-keys",
  anthropic: "https://console.anthropic.com/settings/keys",
  gemini: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
};
export function AiCenter({
  tr,
  initial,
  initialDictation = false,
  scopeControl,
  mailboxes,
  changingScope,
  onEdit,
  native = false,
  start,
  replies,
}: {
  /** The installed app: every AI setting is here and nowhere else. */
  native?: boolean;
  scopeControl?: ReactNode;
  mailboxes?: Account[];
  changingScope?: boolean;
  start?: AiPart;
  replies?: () => void;
  onEdit?: (dirty: boolean, busy: boolean) => void;
  tr: Tr;
  initial?: ProviderId;
  initialDictation?: boolean;
}) {
  const { profile, pending, refresh, save, invoke, mailbox } = useAi();
  const [dictation, setDictation] = useState(initialDictation);
  const [selection, select] = useState<Preferences["writer"] | undefined>(
    initial,
  );
  const [changes, stage] = useState<Partial<Preferences>>({});
  const [key, secret] = useState("");
  const [msg, notify] = useState("");
  const [busy, wait] = useState(false);
  const [decision, ask] = useState<"test" | "remove">();
  const [assigned, assign] = useState(false);
  const [part, open] = useState<AiPart | undefined>(native ? start : undefined);
  const [connected, setAccounts] = useState<Account[]>([]);
  const accounts = mailboxes ?? connected;
  const [auto, setAuto] = useState(() => claraAuto(mailbox ?? ""));
  useEffect(() => {
    if (native && !mailboxes)
      void request<Status>("status").then(
        (s) => setAccounts(s.accounts),
        () => {},
      );
  }, [native, mailboxes]);
  const [verified, verify] = useState<
    Partial<Record<ProviderId, { model: string; ms: number }>>
  >({});
  const [available, list] = useState<{ id: ProviderId; models: string[] }>();
  const [error, warn] = useState(false);

  const base = profile ?? defaults;
  const prefs = { ...base, ...changes, writer: selection ?? base.writer };
  const id = dictation
    ? prefs.voice === "local"
      ? undefined
      : "openai"
    : isProvider(prefs.writer)
      ? prefs.writer
      : undefined;
  const onMachine = id === "ollamaLocal";
  const saved = id && profile?.keys.includes(id);
  const local = profile?.localRuntime;
  const [detected, catalog] = useState<string[] | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    catalog(undefined);
    if (!onMachine || !local) return;
    const controller = new AbortController();
    localModels(controller.signal).then(
      ({ models }) => {
        if (!controller.signal.aborted) catalog(models);
      },
      () => {
        if (!controller.signal.aborted) catalog(null);
      },
    );
    return () => controller.abort();
  }, [onMachine, local, attempt]);
  if (
    onMachine &&
    base.writer !== "ollamaLocal" &&
    !changes.models &&
    (prefs.models.ollamaLocal === defaults.models.ollamaLocal ||
      (detected?.length && !detected.includes(prefs.models.ollamaLocal)))
  ) {
    prefs.models = {
      ...prefs.models,
      ollamaLocal: detected?.includes(prefs.models.ollamaLocal)
        ? prefs.models.ollamaLocal
        : (detected?.[0] ?? ""),
    };
  }
  const modelList = id
    ? onMachine
      ? (detected ?? [])
      : available?.id === id
        ? available.models
        : models[id]
    : [];
  const configured = profile
    ? [...profile.keys, ...(local ? ["ollamaLocal" as const] : [])]
    : [];
  async function fetchCatalog() {
    if (!profile || (id !== "nebius" && id !== "openai")) return;
    wait(true);
    warn(false);
    notify("");
    try {
      const result = await cloudModels(profile, id, key.trim() || undefined);
      list({ id, models: result.models });
      notify(
        result.models.length +
          tr(
            " models listed. Check compatibility before use.",
            " modelos disponibles. Verifica la compatibilidad antes de usar uno.",
          ),
      );
    } catch (e) {
      warn(true);
      notify(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  const changed = Object.keys(changes).length > 0 || !!key;
  const dirty = !!profile && (changed || prefs.writer !== base.writer);
  function reset() {
    if (key && id) verify((v) => ({ ...v, [id]: undefined }));
    list(undefined);
    select(undefined);
    stage({});
    secret("");
    ask(undefined);
    notify("");
  }
  function update(v: Partial<Preferences>) {
    if (id && v.models) verify((old) => ({ ...old, [id]: undefined }));
    stage({ ...changes, ...v });
    notify("");
    ask(undefined);
  }
  function discard() {
    return confirm(
      tr("Discard unsaved changes?", "¿Descartar cambios sin guardar?"),
    );
  }
  function switchFunction(next: boolean) {
    if ((!part && !assigned && next === dictation) || (dirty && !discard()))
      return;
    open(undefined);
    assign(false);
    reset();
    setDictation(next);
  }
  function visit(next: AiPart) {
    if (part === next || (dirty && !discard())) return;
    reset();
    assign(false);
    open(next);
  }
  function choose(value: Preferences["writer"]) {
    if (value === prefs.writer || (changed && !discard())) return;
    reset();
    select(value);
  }
  async function submit(action: "save" | "remove" | "test" | "connect") {
    if (!profile || busy) return;
    wait(true);
    notify("");
    warn(false);
    ask(undefined);
    try {
      if (action === "test" && id) {
        const start = performance.now();
        verify((v) => ({ ...v, [id]: undefined }));
        await invoke("test", {
          provider: id,
          key: key.trim() || undefined,
          model: prefs.models[id],
        });
        verify((v) => ({
          ...v,
          [id]: {
            model: prefs.models[id],
            ms: Math.round(performance.now() - start),
          },
        }));
        notify(
          tr(
            "Connection works. Save, then test every feature below.",
            "La conexión funciona. Guarda y prueba abajo todas las funciones.",
          ),
        );
      } else {
        const remove = action === "remove";
        const {
          models: choices,
          voice,
          writer,
          style,
          daily,
        } = remove ? profile : prefs;
        const routes = { ...prefs.routes };
        if (remove)
          for (const fn of ["reading", "automation"] as const)
            if (routes[fn] === id) delete routes[fn];
        await save({
          id,
          key: remove ? undefined : key.trim() || undefined,
          remove,
          prefs: {
            routes,
            models: choices,
            style,
            daily,
            writer:
              action === "connect"
                ? profile.writer
                : remove && writer === id
                  ? "demo"
                  : writer,
            voice: remove && id === "openai" ? "local" : voice,
          },
        });
        // Saving is the one permission. The screen says so next to the button.
        const reader = accounts.find((a) => a.kind !== "smtp");
        if (native && !remove && !dictation && action === "save" && reader)
          for (const provider of new Set([
            writer,
            routes.reading,
            routes.automation,
          ]))
            if (isProvider(provider))
              await request("permissions", {
                id: reader.id,
                provider,
                op: "allow",
              });
        if (id && (remove || key || prefs.models[id] !== base.models[id])) {
          verify((v) => ({ ...v, [id]: undefined }));
          list(undefined);
        }
        reset();
        notify(
          assigned
            ? tr("Assignments saved.", "Funciones guardadas.")
            : action === "connect"
              ? tr(
                  "Connection saved. Writing provider unchanged.",
                  "Conexión guardada. Se conserva el proveedor de redacción.",
                )
              : remove
                ? tr("Key removed from iClare.", "Clave eliminada de iClare.")
                : dictation
                  ? tr("Dictation settings saved.", "Dictado guardado.")
                  : native
                    ? routed && routed !== prefs.writer
                      ? tr(
                          "Saved. Clara still uses ",
                          "Guardado. Clara sigue usando ",
                        ) +
                        names[routed] +
                        tr(", chosen in Advanced.", ", elegido en Avanzado.")
                      : tr(
                          "Saved. Clara uses it now.",
                          "Guardado. Clara ya lo usa.",
                        )
                    : tr("Writing settings saved.", "Redacción guardada."),
        );
      }
    } catch (e) {
      warn(true);
      notify(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  const writerName = (v: Preferences["writer"]) =>
    isProvider(v)
      ? names[v]
      : v === "demo"
        ? native
          ? tr("Without AI", "Sin IA")
          : tr("Local templates", "Plantillas locales")
        : tr("On-device AI", "IA del dispositivo");
  const voiceName = (v: Preferences["voice"]) =>
    v === "local"
      ? profile?.nativeVoice
        ? tr("Whisper on this PC", "Whisper en este equipo")
        : tr("On device", "En el dispositivo")
      : v === "whisper-1"
        ? "Whisper · OpenAI"
        : "GPT Transcribe · OpenAI";
  const writingLabel = native
    ? tr("AI model", "Modelo de IA")
    : tr("Writing", "Redacción");
  // Clara cannot run on the browser's own model, so the app does not offer it.
  /** Clara's own model, when it was set apart in Advanced. */
  const routed = base.routes?.automation;
  const engines = ([...providers, "device", "demo"] as const).filter(
    (p) => !native || p !== "device" || prefs.writer === p,
  );
  const limitField = (
    <label>
      {tr("Requests per day (1–200)", "Solicitudes al día (1–200)")}
      <input
        type="number"
        min="1"
        max="200"
        value={prefs.daily || ""}
        onChange={(e) => update({ daily: Number(e.target.value) })}
      />
      {native && (
        <small>
          {tr(
            "Clara uses 1 to 10 per message.",
            "Clara usa entre 1 y 10 por mensaje.",
          )}
        </small>
      )}
    </label>
  );
  const voiceLabel = tr("Dictation", "Dictado");
  useEffect(() => onEdit?.(dirty, busy), [onEdit, dirty, busy]);
  return (
    <div className="history studio aiCenter">
      <h1>{tr("AI settings", "Configuración de IA")}</h1>
      {native ? (
        scopeControl
      ) : (
        <p>
          {tr(
            "Choose how iClare writes and transcribes for your profile across mailboxes.",
            "Elige cómo redactar y transcribir en todos los buzones de tu perfil.",
          )}
        </p>
      )}
      {!native &&
        profile &&
        profile.writer === "demo" &&
        !dictation &&
        !dirty && (
          <div className="aiChips">
            {local && (
              <button onClick={() => choose("ollamaLocal")}>
                {tr("On this computer", "En este equipo")} · Ollama
              </button>
            )}
            <button onClick={() => choose("openai")}>
              {tr("Connect a provider", "Conectar un proveedor")}
            </button>
          </div>
        )}
      <div className="centerGrid" inert={changingScope}>
        <div className="providerRail">
          <section className="glass">
            <button
              disabled={busy}
              aria-pressed={!part && !assigned && !dictation}
              onClick={() => switchFunction(false)}
            >
              <I name={native ? "brain" : "writing"} />
              <span>
                <b>{writingLabel}</b>
                <span>{writerName(native ? base.writer : prefs.writer)}</span>
              </span>
            </button>
            {native && (
              <button
                disabled={busy}
                aria-pressed={part === "clara"}
                onClick={() => visit("clara")}
              >
                <I name="sparkles" />
                <span>
                  <b>Clara</b>
                  <span>
                    {auto
                      ? tr("Organizes directly", "Organiza directamente")
                      : tr("Asks before changes", "Pregunta antes de cambiar")}
                  </span>
                </span>
              </button>
            )}
            <button
              disabled={busy}
              aria-pressed={!part && !assigned && dictation}
              onClick={() => switchFunction(true)}
            >
              <I name="microphone" />
              <span>
                <b>{voiceLabel}</b>
                <span>{voiceName(prefs.voice)}</span>
              </span>
            </button>
            {native && (
              <button
                disabled={busy}
                aria-pressed={part === "tools"}
                onClick={() => visit("tools")}
              >
                <I name="plug-connected" />
                <span>
                  <b>{tr("Tools", "Herramientas")}</b>
                  <span>Notion, Todoist, Zapier…</span>
                </span>
              </button>
            )}
            {native && (
              <button
                disabled={busy}
                aria-pressed={part === "connect"}
                onClick={() => visit("connect")}
              >
                <I name="mcp" />
                <span>
                  <b>{tr("Other AIs", "Otras IA")}</b>
                  <span>Claude, Codex, Cursor</span>
                </span>
              </button>
            )}
            <button
              disabled={!profile || busy}
              aria-pressed={!part && assigned}
              onClick={() => {
                if ((!part && assigned) || (dirty && !discard())) return;
                reset();
                open(undefined);
                assign(true);
              }}
            >
              <I name="adjustments-horizontal" />
              <span>
                <b>
                  {native
                    ? tr("Advanced", "Avanzado")
                    : tr("Assignments", "Por función")}
                </b>
                <span>
                  {native
                    ? routed && routed !== base.writer
                      ? tr("Clara uses ", "Clara usa ") + names[routed]
                      : tr("Another model per task", "Otro modelo por tarea")
                    : tr("Reading and rules", "Lectura y reglas")}
                </span>
              </span>
            </button>
          </section>
          {!part && !assigned && !onMachine && !dictation && (
            <section className="glass aiMeter">
              <h2>
                <I name="activity" />
                {tr("Today", "Hoy")}
              </h2>
              <b>
                {profile?.used ?? 0} / {profile?.daily ?? defaults.daily}
              </b>
              <progress
                aria-label={tr("Daily usage", "Uso diario")}
                max={profile?.daily ?? 30}
                value={profile?.used ?? 0}
              />
              <p>
                {tr(
                  "Requests, including connection checks and failed attempts. Resets at midnight UTC.",
                  "Solicitudes, incluidas verificaciones e intentos fallidos. Se reinicia a medianoche UTC.",
                )}
              </p>
            </section>
          )}
        </div>
        {part === "clara" ? (
          <ClaraSettings
            tr={tr}
            accounts={accounts}
            mailbox={mailbox}
            replies={replies}
            changed={() => setAuto(claraAuto(mailbox ?? ""))}
          />
        ) : part === "tools" ? (
          <div className="glass claraPane">
            <ClaraTools tr={tr} />
          </div>
        ) : part === "connect" ? (
          <div className="glass claraPane">
            <ClaraConnect tr={tr} accounts={accounts} />
          </div>
        ) : assigned && profile ? (
          <section className="glass setup functionRouting">
            <h2>
              {native
                ? tr("Another model per task", "Otro modelo por tarea")
                : tr("AI by function", "IA por función")}
            </h2>
            {native ? (
              <p>
                {tr(
                  "Most people leave this as it is: everything uses ",
                  "Lo normal es dejarlo así: todo usa ",
                )}
                <strong>{writerName(base.writer)}</strong>.
              </p>
            ) : (
              <>
                <p>
                  {tr("Writing", "Redacción")} ·{" "}
                  <strong>{writerName(base.writer)}</strong>
                </p>
                <p>
                  {tr("Dictation", "Dictado")} ·{" "}
                  <strong>{voiceName(base.voice)}</strong>
                </p>
              </>
            )}
            {(["reading", "automation"] as const).map((fn) => (
              <label key={fn}>
                {fn === "reading"
                  ? tr(
                      "Summaries and suggested replies",
                      "Resúmenes y respuestas sugeridas",
                    )
                  : native
                    ? tr(
                        "Clara and what she does alone",
                        "Clara y lo que hace sola",
                      )
                    : tr(
                        "Automations, filters and requests to Clara",
                        "Automatizaciones, filtros y órdenes a Clara",
                      )}
                <select
                  disabled={busy}
                  value={prefs.routes?.[fn] ?? ""}
                  onChange={(e) =>
                    update({
                      routes: {
                        ...prefs.routes,
                        [fn]: e.target.value || undefined,
                      },
                    })
                  }
                >
                  <option value="">
                    {native
                      ? tr("The same model", "El mismo modelo")
                      : tr("Same as writing", "Igual que redacción")}
                  </option>
                  {configured.map((p) => (
                    <option value={p} key={p}>
                      {names[p]} · {prefs.models[p]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <p>
              {native
                ? tr(
                    "Only providers with a saved key appear here. Add them in AI model.",
                    "Aquí solo aparecen los proveedores con clave guardada. Añádelos en Modelo de IA.",
                  )
                : tr(
                    "Configure providers in Writing. Each request uses only your chosen provider. Rules run locally.",
                    "Configura los proveedores en Redacción. Cada solicitud usa el proveedor elegido. Las reglas se ejecutan en tu equipo.",
                  )}
            </p>
            {native && (
              <p className="aiReach">
                {tr(
                  "When you save, you let the ones you choose read your mail to help you. ",
                  "Al guardar, permites que los que elijas lean tu correo para ayudarte. ",
                ) + aiReach(false, tr)}
              </p>
            )}
            <div className="configActions">
              <button
                className="primary"
                disabled={!dirty || busy}
                onClick={() => submit("save")}
              >
                {tr("Save changes", "Guardar cambios")}
              </button>
            </div>
            {msg && <p role={error ? "alert" : "status"}>{msg}</p>}
          </section>
        ) : (
          <section className="glass setup">
            <div className="functionTitle">
              <h2>
                {dictation
                  ? tr("Voice dictation", "Dictado por voz")
                  : native
                    ? tr("Choose your AI", "Elige tu IA")
                    : tr("Writing and summaries", "Redacción y resúmenes")}
              </h2>
              {dirty && (
                <small>{tr("Unsaved changes", "Cambios sin guardar")}</small>
              )}
            </div>
            <div
              className="providerOptions"
              role="group"
              aria-label={dictation ? voiceLabel : writingLabel}
            >
              {dictation
                ? voices.map((voice) => (
                    <button
                      key={voice}
                      disabled={busy || !profile}
                      aria-pressed={prefs.voice === voice}
                      onClick={() => {
                        if (
                          voice === prefs.voice ||
                          (voice === "local" && key && !discard())
                        )
                          return;
                        if (voice === "local") secret("");
                        update({ voice });
                      }}
                    >
                      <Brand id={voice === "local" ? "voice" : "openai"} />
                      {voiceName(voice)}
                    </button>
                  ))
                : engines.map((p) => (
                    <button
                      key={p}
                      disabled={
                        busy ||
                        (p === "ollamaLocal" && !local) ||
                        (p === "device" && !("LanguageModel" in window))
                      }
                      title={
                        p === "device" && !("LanguageModel" in window)
                          ? tr(
                              "On-device AI unavailable",
                              "IA del dispositivo no disponible",
                            )
                          : undefined
                      }
                      aria-pressed={prefs.writer === p}
                      onClick={() => choose(p)}
                    >
                      <Brand id={p} />
                      <span>{writerName(p)}</span>
                      {native && profile?.writer === p && (
                        <small>{tr("In use", "En uso")}</small>
                      )}
                      {isProvider(p) && profile?.keys.includes(p) && (
                        <I name="lock" size={14} />
                      )}
                    </button>
                  ))}
            </div>
            {id && (
              <div className="providerHeading">
                <h2>{names[id]}</h2>
                <span className="badgeState">
                  <I
                    name={onMachine ? "server" : saved ? "lock" : "key"}
                    size={15}
                  />
                  {onMachine
                    ? tr("No API key required", "No requiere clave API")
                    : key.trim()
                      ? tr("Unsaved key", "Clave sin guardar")
                      : saved
                        ? tr("Key saved", "Clave guardada")
                        : tr("No key", "Sin clave")}
                </span>
              </div>
            )}
            {id && verified[id]?.model === prefs.models[id] && (
              <p className="verifiedModel" role="status">
                <I name="check" />
                {tr(
                  "Verified in this session",
                  "Verificado en esta sesión",
                )} · {verified[id]?.ms} ms
              </p>
            )}
            {!profile ? (
              <div className="serviceAlert" role="status">
                {pending
                  ? tr("Loading profile…", "Cargando perfil…")
                  : tr(
                      "The AI service is unavailable. Check the connection before saving a key.",
                      "La configuración requiere el sitio privado o el servidor local de IA. No se pueden guardar claves aquí.",
                    )}
                {!pending && (
                  <button onClick={refresh}>
                    <I name="cloud-download" />
                    {tr("Retry", "Reintentar")}
                  </button>
                )}
              </div>
            ) : id && !onMachine ? (
              <p className="vaultNotice">
                <I name="shield-check" />
                {profile.protectedAi
                  ? tr(
                      "Your keys stay encrypted on this computer until you remove them.",
                      "Tus claves quedan cifradas en este equipo hasta que las elimines.",
                    )
                  : local
                    ? tr(
                        "Protected storage unavailable. Keys last only until you close the app.",
                        "El almacenamiento protegido no está disponible. Las claves se perderán al cerrar la aplicación.",
                      )
                    : tr(
                        "Keys are encrypted per user.",
                        "Las claves se cifran por usuario.",
                      )}
              </p>
            ) : (
              !id && (
                <p className="vaultNotice">
                  <I name="device-desktop" />
                  {dictation
                    ? profile?.nativeVoice
                      ? tr(
                          "Offline dictation is ready. Press the microphone to start and press again to stop. Audio stays on this computer.",
                          "Dictado local listo. Pulsa el micrófono para empezar y vuelve a pulsarlo para detenerlo. El audio se queda en este equipo.",
                        )
                      : tr(
                          "Requires on-device speech recognition and microphone access.",
                          "Requiere reconocimiento de voz en el equipo y acceso al micrófono.",
                        )
                    : prefs.writer === "device"
                      ? tr(
                          "Requires a compatible model on this device.",
                          "Requiere un modelo compatible en el dispositivo.",
                        )
                      : tr(
                          "Use local templates without an AI provider.",
                          "Usa plantillas locales sin conectar un proveedor de IA.",
                        )}
                </p>
              )
            )}
            {onMachine && (
              <div className="localGuide">
                <p role="status">
                  {!local
                    ? tr(
                        "Open the desktop app to use Ollama.",
                        "Abre la aplicación de escritorio para usar Ollama.",
                      )
                    : detected === undefined
                      ? tr("Looking for Ollama…", "Buscando Ollama…")
                      : detected === null
                        ? tr(
                            "Ollama is not responding. Open Ollama on this computer and retry.",
                            "Ollama no responde. Abre Ollama en este equipo y vuelve a intentarlo.",
                          )
                        : !detected.length
                          ? tr(
                              "Install a local chat model in Ollama and refresh.",
                              "Instala un modelo de chat local en Ollama y actualiza la lista.",
                            )
                          : tr(
                              "Ollama connected · Select an installed model below.",
                              "Ollama conectado · Elige un modelo instalado abajo.",
                            )}
                </p>
                {local && (
                  <button
                    type="button"
                    disabled={detected === undefined || busy}
                    onClick={() => retry((n) => n + 1)}
                  >
                    {tr("Refresh models", "Actualizar modelos")}
                  </button>
                )}
                {local && detected === null && (
                  <a
                    href={links.ollamaLocal}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <I name="download" />
                    {tr("Install Ollama", "Instalar Ollama")}
                  </a>
                )}
                {local && (
                  <small>
                    127.0.0.1:11434 ·{" "}
                    {tr(
                      "Save your selection, then check the model.",
                      "Guarda tu selección y pulsa «Verificar modelo».",
                    )}
                  </small>
                )}
              </div>
            )}
            <fieldset disabled={!profile || busy || (onMachine && !local)}>
              {id && !onMachine && (
                <>
                  <div className="controlName">
                    <label htmlFor="apiKey">
                      <I name="key" />
                      {tr("API key", "Clave API")}
                    </label>
                    <a
                      href={links[id]}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {tr("Get a key", "Obtener clave")}
                      <I name="external-link" size={15} />
                    </a>
                  </div>
                  <input
                    id="apiKey"
                    type="password"
                    autoComplete="new-password"
                    maxLength={2048}
                    spellCheck={false}
                    value={key}
                    placeholder={
                      saved
                        ? tr(
                            "Enter a new key to replace",
                            "Introduce otra clave para reemplazarla",
                          )
                        : tr(
                            "Paste your personal API key",
                            "Pega tu clave API personal",
                          )
                    }
                    onChange={(e) => {
                      list(undefined);
                      verify((v) => ({ ...v, [id]: undefined }));
                      secret(e.target.value);
                      notify("");
                      ask(undefined);
                    }}
                  />
                </>
              )}
              {id && !dictation && (
                <>
                  {(id === "openai" || id === "nebius") &&
                    (saved || !!key.trim()) && (
                      <button
                        className="outline catalogAction"
                        type="button"
                        disabled={busy || (!!key && !key.trim())}
                        onClick={fetchCatalog}
                      >
                        <I name="refresh" size={16} />
                        {tr(
                          "List models from my account",
                          "Consultar modelos de mi cuenta",
                        )}
                      </button>
                    )}
                  <label htmlFor="modelId">
                    <I name="brain" />
                    {native
                      ? tr("Model", "Modelo")
                      : tr("Writing model ID", "Modelo de escritura")}
                  </label>
                  <input
                    id="modelId"
                    list="modelChoices"
                    autoComplete="off"
                    spellCheck={false}
                    value={prefs.models[id]}
                    onChange={(e) =>
                      update({
                        models: {
                          ...prefs.models,
                          [id]: e.target.value.trim(),
                        },
                      })
                    }
                  />
                  {onMachine &&
                    !!detected?.length &&
                    !detected.includes(prefs.models[id]) && (
                      <p role="status">
                        {tr(
                          "This model is not in the installed list.",
                          "Este modelo no aparece entre los instalados.",
                        )}
                      </p>
                    )}
                  <datalist id="modelChoices">
                    {modelList.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <div className="quickModels">
                    {modelList.slice(0, 12).map((m) => (
                      <button
                        key={m}
                        aria-pressed={prefs.models[id] === m}
                        onClick={() =>
                          update({ models: { ...prefs.models, [id]: m } })
                        }
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {dictation && id && (
                <p>
                  {tr(
                    "Writing and dictation share your OpenAI key.",
                    "Redacción y dictado comparten tu clave de OpenAI.",
                  )}
                </p>
              )}
              {native && !dictation && id && !onMachine && limitField}
              {!dictation && id && (!native || !!base.style) && (
                <details className="aiMore">
                  <summary>
                    <I name="adjustments-horizontal" />
                    {onMachine || native
                      ? tr("Writing style", "Estilo de escritura")
                      : tr(
                          "Writing style and daily limit",
                          "Estilo de escritura y límite diario",
                        )}
                  </summary>
                  <label>
                    {tr(
                      "Instructions included in writing requests",
                      "Instrucciones incluidas en las solicitudes de escritura",
                    )}
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={prefs.style}
                      onChange={(e) => update({ style: e.target.value })}
                      placeholder={tr(
                        "Keep it concise. Use a warm tone.",
                        "Sé breve y mantén un tono cercano.",
                      )}
                    />
                  </label>
                  {!onMachine && !native && limitField}
                </details>
              )}
              {id && native && !dictation && (
                <p className="aiReach">
                  {tr("When you save, you let ", "Al guardar, permites que ") +
                    names[id] +
                    tr(
                      " read your mail to help you. ",
                      " lea tu correo para ayudarte. ",
                    ) +
                    aiReach(onMachine, tr)}
                </p>
              )}
              {id && !onMachine && (!native || dictation) && (
                <p>
                  {tr(
                    "API usage may incur charges. You approve each transfer.",
                    "El uso de la API puede tener coste. Tú autorizas cada envío de datos.",
                  )}
                </p>
              )}
              {decision && id ? (
                <div className="decision">
                  <p>
                    {decision === "test" && onMachine
                      ? tr(
                          "Check the installed model without email content?",
                          "¿Verificar el modelo instalado sin enviar correos?",
                        )
                      : decision === "test"
                        ? tr(
                            "Send a short verification request to ",
                            "¿Enviar una solicitud de verificación a ",
                          ) +
                          names[id] +
                          " · " +
                          prefs.models[id] +
                          tr(
                            "? This may incur charges. No mail is included and changes are not saved.",
                            "? Puede tener coste. No incluye correos ni guarda cambios.",
                          )
                        : tr(
                            "Remove this key and disable its features? This does not revoke it at the provider.",
                            "¿Quitar la clave y desactivar sus funciones? Esto no la revoca en el proveedor.",
                          )}
                  </p>
                  <button onClick={() => ask(undefined)}>
                    <I name="x" />
                    {tr("Cancel", "Cancelar")}
                  </button>
                  <button className="primary" onClick={() => submit(decision)}>
                    <I name={decision === "test" ? "test-pipe" : "trash"} />
                    {decision === "test"
                      ? tr("Check connection", "Verificar conexión")
                      : tr("Confirm removal", "Confirmar eliminación")}
                  </button>
                </div>
              ) : (
                <div className="configActions">
                  {!dictation &&
                    id &&
                    prefs.writer !== base.writer &&
                    (!native || isProvider(base.writer)) &&
                    (saved || key.trim() || onMachine) && (
                      <button
                        type="button"
                        disabled={!prefs.models[id].trim()}
                        onClick={() => submit("connect")}
                      >
                        {native
                          ? tr("Save without using it", "Guardar sin usarlo")
                          : tr("Save connection only", "Guardar solo conexión")}
                      </button>
                    )}
                  {saved && (
                    <button disabled={changed} onClick={() => ask("remove")}>
                      <I name="trash" />
                      {tr("Remove", "Quitar")}
                    </button>
                  )}
                  {!dictation &&
                    (saved || !!key.trim() || (onMachine && local)) && (
                      <button
                        disabled={
                          busy ||
                          !profile ||
                          !id ||
                          !prefs.models[id].trim() ||
                          (!!key && !key.trim())
                        }
                        onClick={() => ask("test")}
                      >
                        <I name="test-pipe" />
                        {tr("Check model", "Verificar modelo")}
                      </button>
                    )}
                  {dirty && (
                    <button onClick={reset}>
                      {tr("Discard changes", "Descartar cambios")}
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={
                      !dirty ||
                      (!!id && !onMachine && !saved && !key.trim()) ||
                      (!!id && !dictation && !prefs.models[id].trim())
                    }
                    onClick={() => submit("save")}
                  >
                    <I name="check" />
                    {busy
                      ? tr("Working…", "Procesando…")
                      : tr("Save changes", "Guardar cambios")}
                  </button>
                </div>
              )}
              {msg && <p role={error ? "alert" : "status"}>{msg}</p>}
            </fieldset>
            {!dictation && id && !dirty && (saved || onMachine) && (
              <AiCheck tr={tr} key={id + prefs.models[id]} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
