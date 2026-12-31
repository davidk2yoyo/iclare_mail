# iClare Mail para macOS

El instalador es para Mac con Apple Silicon y macOS 13.5 o posterior, y se descarga desde la web, fuera de la Mac App Store. El identificador es `com.innovaly.iclaremail`. La firma muestra el nombre del titular del equipo de Apple.

## Cómo se genera

El flujo **Desktop** de GitHub hace todo el proceso. No hace falta un Mac propio.

1. `native (macos-15)` compila la aplicación sin credenciales, incluye Node 24 oficial y la abre tres veces para comprobar el guardado en el Llavero. Entrega el resultado como `mac-stage`.
2. `sign-mac` recibe ese resultado en otra máquina, donde no se ejecuta npm ni Cargo. Carga las identidades en un llavero temporal, firma la aplicación y el instalador, espera la aceptación de Apple y adjunta el ticket.
3. Borra las identidades, instala el paquete, comprueba Gatekeeper y vuelve a abrir la aplicación. Solo entonces entrega `desktop-macOS`.

Si falta un secreto, Apple rechaza el paquete o falla una comprobación, no se entrega ningún instalador. Generar el paquete no lo publica. Para publicarlo hay que incluir `mac` en `distribution/beta.json`, como explica la [guía de publicación](README.md).

## Secretos de GitHub

Están en **Settings → Secrets and variables → Actions**. No los compartas por chat ni los guardes en Git.

| Nombre | Contenido |
| --- | --- |
| `MAC_APP_P12` | Certificado Developer ID Application con su clave, en base64 |
| `MAC_INSTALLER_P12` | Certificado Developer ID Installer con su clave, en base64 |
| `MAC_P12_PASSWORD` | Contraseña de los dos archivos .p12 |
| `APPLE_API_KEY_P8` | Clave de equipo de App Store Connect con acceso Developer |
| `APPLE_API_KEY_ID` | Identificador de esa clave |
| `APPLE_API_ISSUER_ID` | Issuer ID que aparece encima de las claves |

Los certificados caducan. Para renovarlos, el **Account Holder** crea una solicitud CSR distinta para cada uno, los genera en [Certificates](https://developer.apple.com/account/resources/certificates/list) y sustituye los tres primeros secretos. Mantén el mismo equipo: el Llavero reconoce la aplicación por su firma y otro equipo haría que pidiera permiso para leer la clave guardada.

## Dónde guarda los datos

La clave del correo está en el Llavero de inicio de sesión, con el nombre `com.innovaly.iclaremail`. Los archivos cifrados están en `~/Library/Application Support/com.innovaly.iclaremail`. Si borras la clave del Llavero, esos archivos ya no se pueden abrir. La aplicación no los modifica y avisa de que las cuentas durarán hasta cerrarla. Para empezar de cero, cierra la aplicación y retira esa carpeta.

## Prueba manual antes de publicar

En un Mac real, con el paquete descargado desde el navegador:

- Se instala y abre sin avisos de bloqueo y sin tener Node instalado.
- Una cuenta de prueba guardada sigue ahí al cerrar y abrir.
- El dictado pide permiso para el micrófono con su explicación.
- Una versión nueva instalada encima conserva la cuenta sin pedir la contraseña del Llavero.

## Firmar en un Mac propio

También se puede firmar en local con las dos identidades en el llavero y un perfil de `notarytool`. Usa Node 24 oficial de nodejs.org. El de Homebrew depende de otros archivos y se rechaza.

```bash
npm ci --ignore-scripts && npm run build:desktop
npx --yes @tauri-apps/cli@2.13.1 icon public/brand/app-512.png
(cd src-tauri && cargo metadata --locked --format-version 1 > metadata.json && cargo build --release --locked)
npm run desktop:stage && node scripts/check-desktop.mjs
export ICLARE_SIGN_MACOS=1
export ICLARE_APP_IDENTITY='Developer ID Application: NOMBRE LEGAL (TU_TEAM_ID)'
export ICLARE_PKG_IDENTITY='Developer ID Installer: NOMBRE LEGAL (TU_TEAM_ID)'
export ICLARE_NOTARY_PROFILE='iclare-mail'
bash distribution/package.sh
```

## Documentación oficial

- [Developer ID y rol requerido](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)
- [Solicitud CSR](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/)
- [Notarización con notarytool](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool)
