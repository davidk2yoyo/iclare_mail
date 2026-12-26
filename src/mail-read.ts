import { request } from "./MailConnections";
import type { Tr } from "./AiSession";
export async function readMailbox<T>(
  route: "open" | "older" | "sync",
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
    case "scope":
      return tr(
        "Reconnect with permission to read messages.",
        "Vuelve a conectar la cuenta con permiso para leer mensajes.",
      );
    case "size":
      return tr(
        "Exceeds the local size limit.",
        "Supera el límite de tamaño local.",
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
