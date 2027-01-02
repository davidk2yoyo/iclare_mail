import { memory } from "./desktop-memory";
import { request } from "./MailConnections";
import type { Tr } from "./AiSession";
export async function readMailbox<T>(
  route: "open" | "older" | "sync" | "folder",
  args: object,
  current = () => true,
) {
  for (const delay of [250, 500, 1000, 1500, 2000, 3000]) {
    try {
      return await request<T>(route, args);
    } catch (err) {
      if (!(err instanceof Error) || err.message !== "busy" || !current())
        throw err;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!current()) throw err;
    }
  }
  return request<T>(route, args);
}
export function reason(e: unknown, tr: Tr) {
  switch (e instanceof Error ? e.message : "") {
    case "auth":
      return tr(
        "Sign-in failed. Check the username and password in Settings.",
        "El servidor rechazó el acceso. Revisa el usuario y la contraseña en Ajustes.",
      );
    case "dns":
      return tr(
        "Mail server not found. Check the server name and network.",
        "No se encontró el servidor de correo. Revisa el nombre del servidor y la red.",
      );
    case "timeout":
      return tr(
        "The mail server took too long to respond.",
        "El servidor de correo tardó demasiado en responder.",
      );
    case "busy":
      return tr(
        "This account is syncing. Retry in a moment.",
        "La cuenta se está sincronizando. Vuelve a intentarlo en un momento.",
      );
    case "stale":
      return tr(
        "Review these changes again before applying them.",
        "Vuelve a revisar los cambios antes de aplicarlos.",
      );
    case "notEmpty":
      return tr(
        "Empty this folder and its subfolders before deleting it.",
        "Vacía la carpeta y sus subcarpetas antes de eliminarla.",
      );
    case "duplicate":
      return tr(
        "A folder with that name already exists.",
        "Ya existe una carpeta con ese nombre.",
      );
    case "invalid":
      return tr(
        "The server or folder does not allow this. Check the name.",
        "El servidor o la carpeta no lo permiten. Revisa el nombre.",
      );
    case "uncertain":
      return tr(
        "The server did not confirm the change. Refresh before repeating it.",
        "El servidor no confirmó el cambio. Actualiza antes de repetirlo.",
      );
    case "scope":
      return tr(
        "This account or server does not allow this action.",
        "Esta cuenta o su servidor no permiten esta acción.",
      );
    case "eml":
      return tr(
        "Cannot preview this message. You can still download the original.",
        "No se pudo abrir este mensaje. Puedes descargar el original.",
      );
    case "size":
      return tr(
        "Exceeds the local size limit.",
        "Supera el límite de tamaño local.",
      );
    case "reauth":
      return tr(
        "Sign in again in Settings, Accounts.",
        "Vuelve a entrar en Ajustes, Cuentas.",
      );
    case "expired":
      return tr(
        "Session expired. Reconnect the account.",
        "Sesión caducada. Vuelve a conectar la cuenta.",
      );
    case "changed":
      return tr(
        "The mailbox changed. Sync and try again.",
        "La bandeja cambió. Sincroniza e inténtalo otra vez.",
      );
    default:
      return tr(
        "Could not complete the request. Check the connection.",
        "No se pudo completar la solicitud. Revisa la conexión.",
      );
  }
}

// A switch of the selected mailbox must not start a second sync for the same
// account. Never share sends, approvals, edits or connection attempts.
const running = new Map<string, Promise<unknown>>();
export function syncMailbox(id: string, current: () => boolean) {
  const key = memory.generation + ":" + id;
  const existing = running.get(key);
  if (existing) return existing;
  const result = readMailbox("sync", { id }, current).finally(() =>
    running.delete(key),
  );
  running.set(key, result);
  return result;
}
