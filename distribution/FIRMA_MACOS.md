# Firmar iClare Mail para macOS

Esta guía cubre el instalador web para Mac con Apple Silicon, fuera de la Mac App Store. El identificador es `com.innovaly.iclaremail`. La firma identifica al titular del equipo de Apple. Si quieres que aparezca la razón social de INNOVALY, comprueba que seleccionaste el equipo de la organización antes de generar los certificados.

## 1. Preparar la cuenta una sola vez

1. Confirma que la membresía del [Apple Developer Program](https://developer.apple.com/account/) esté activa y que tengas el rol **Account Holder** del equipo correcto. En **Membership details**, anota el **Team ID**. Revisa antes si el llavero de tu Mac ya tiene las dos identidades válidas con sus claves privadas. En ese caso puedes reutilizarlas.
2. En el Mac de firma, abre **Acceso a Llaveros → Asistente para Certificados → Solicitar un certificado de una autoridad de certificación**. Escribe tu correo y un nombre para la clave, deja vacío el correo de la autoridad y guarda la solicitud CSR en disco. Crea una solicitud distinta para cada certificado.
3. En [Certificates, Identifiers & Profiles → Certificates](https://developer.apple.com/account/resources/certificates/list), pulsa **+**. Genera **Developer ID Application** para la aplicación. Repite con **Developer ID Installer** para el paquete. Sube el CSR correspondiente en cada caso. Si te ofrece varias autoridades, elige la opción actual para Xcode moderno.
4. Descarga los dos archivos `.cer` y ábrelos en el mismo Mac. En **Mis certificados** comprueba que al desplegar cada certificado aparece su clave privada. Conserva una copia cifrada de respaldo bajo tu control. No compartas contraseñas, claves privadas, archivos .p12 ni perfiles del llavero por chat o Git.
5. Con la autenticación de dos factores activa, crea una [contraseña específica para apps](https://account.apple.com/) en **Inicio de sesión y seguridad**. Puedes llamarla `iClare Mail Notary`. Abre Terminal con Xcode instalado y sustituye los valores de ejemplo.

```bash
security find-identity -v | grep 'Developer ID'
xcrun notarytool store-credentials iclare-mail --apple-id "tu-correo@example.com" --team-id "TU_TEAM_ID"
```

Introduce la contraseña específica solo cuando la solicite la terminal. El perfil queda en el llavero local. Para esta distribución directa con las capacidades actuales basta con Developer ID y la notarización. Expo, un registro en App Store Connect y los certificados de distribución de iOS quedan fuera de este proceso.

## 2. Generar el paquete en un Mac con Apple Silicon

Usa una copia limpia y revisada de la versión que quieras firmar. Instala Xcode actualizado, Rust estable y Node.js 24 para arm64. La aplicación requiere Node 24 en `/usr/local/bin/node` o `/opt/homebrew/bin/node` también en el Mac de destino. Comprueba que el puerto 4198 esté libre. Desde la raíz del proyecto ejecuta cada paso solo si el anterior terminó bien.

```bash
npm ci --ignore-scripts
npm run licenses
npm run build:desktop
npm test
npx --yes @tauri-apps/cli@2.13.1 icon public/brand/app-512.png
(cd src-tauri && cargo metadata --locked --format-version 1 > metadata.json && cargo build --release --locked)
npm run desktop:stage
node scripts/check-desktop.mjs
```

Copia los nombres completos del llavero, incluidas las palabras Developer ID y el Team ID entre paréntesis. El último comando envía el instalador firmado a Apple para su notarización. No publica la aplicación en GitHub.

```bash
export ICLARE_SIGN_MACOS=1
export ICLARE_APP_IDENTITY='Developer ID Application: NOMBRE LEGAL (TU_TEAM_ID)'
export ICLARE_PKG_IDENTITY='Developer ID Installer: NOMBRE LEGAL (TU_TEAM_ID)'
export ICLARE_NOTARY_PROFILE='iclare-mail'
bash distribution/package.sh
```

El flujo firma la aplicación con Hardened Runtime y sello de tiempo. Firma y comprueba el instalador, espera la aceptación de Apple, adjunta el ticket al paquete y verifica Gatekeeper. El resultado final debe estar en `packages/iClare-Mail-macOS.pkg`. Si falta una identidad, se rechaza la solicitud o falla una verificación, detente. No distribuyas el archivo intermedio de la raíz. Si Apple devuelve un identificador, puedes consultar los detalles en tu Mac.

```bash
xcrun notarytool log ID_DE_SOLICITUD --keychain-profile iclare-mail
```

Haz cada intento en una carpeta limpia para evitar artefactos anteriores. Prueba el instalador final descargado en otro Mac con Gatekeeper activo y Node 24. Comprueba que abre, que permite añadir una cuenta de prueba y que se cierra correctamente. La comprobación del paquete se hace después de adjuntar el ticket.

```bash
pkgutil --check-signature packages/iClare-Mail-macOS.pkg
xcrun stapler validate packages/iClare-Mail-macOS.pkg
spctl --assess --type install --verbose=2 packages/iClare-Mail-macOS.pkg
shasum -a 256 packages/iClare-Mail-macOS.pkg
```

La compilación habitual de GitHub Actions sigue sin identidades de Apple. Para publicar automáticamente un paquete firmado se necesitará una etapa protegida, autorizada y verificada en macOS. Este flujo local no cambia las descargas públicas.

## Documentación oficial

- [Developer ID y rol requerido](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)
- [Solicitud CSR](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/)
- [Contraseñas específicas para apps](https://support.apple.com/es-es/102654)
- [Notarización con notarytool](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool)
