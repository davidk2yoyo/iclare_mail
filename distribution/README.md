# Publicar iClare Mail

## macOS

El flujo Desktop firma y notariza el instalador para Apple Silicon en el trabajo `sign-mac`. La [guía de macOS](FIRMA_MACOS.md) explica los secretos, las comprobaciones y la prueba manual.

La aplicación, la web y [GitHub Releases](https://github.com/davidk2yoyo/iclare_mail/releases) viven en el mismo repositorio. GitHub proporciona un token temporal para cada ejecución. No se necesitan claves personales.

## Beta pública

La publicación parte de una compilación ya probada. Para autorizar una nueva beta, actualiza `distribution/beta.json` en una rama y revisa el cambio antes de integrarlo en main.

- Usa la versión de Tauri, el ID del flujo **Desktop** de GitHub Actions y el SHA completo de ese mismo commit. Debe ser una compilación por push a main o a una rama fix/desktop-* del repositorio. Verify debe haber pasado.
- Escribe las novedades en `es` y `en`. Incluye en `platforms` únicamente los paquetes probados para esa versión (`windows`, `linux`, `mac`). Los de Windows y Linux carecen de firma del editor. Para `mac` también debe haber pasado `sign-mac`.
- Al integrar el archivo en main, **Public beta** descarga los artefactos especificados, comprueba las huellas y genera SHA256SUMS.txt. Sube los archivos a un borrador y valida los tamaños y huellas antes de publicar la versión preliminar `beta-X.Y.Z`. Finalmente vuelve a descargar y verificar cada archivo sin autenticación.
- Si se interrumpe una carga, revisa el borrador y reintenta **Public beta** en main. No se sobrescriben archivos ni publicaciones existentes. Corrige los fallos de una beta publicada con una nueva versión.

La web consulta las versiones públicas al cargar la página. No requiere cambiar enlaces ni volver a desplegar por cada versión. Una compilación de desarrollo por sí sola no publica software.

## Versión estable

1. En main actualiza la versión de escritorio en src-tauri/tauri.conf.json, Cargo.toml y Cargo.lock, y las novedades en distribution/notes.md. Revisa las licencias, los avisos y el estado de las firmas. Solo el paquete de macOS está firmado y notarizado.
2. En [Actions → Release](https://github.com/davidk2yoyo/iclare_mail/actions/workflows/release.yml) pulsa **Run workflow** y elige **main**. Deja la casilla desmarcada para ensayar sin publicar.
3. Cuando el repositorio sea público y hayas aprobado la distribución, marca **Publicar esta versión de main para descarga gratuita** y ejecuta el flujo. GitHub creará la etiqueta a partir de la versión de escritorio. También puedes publicar enviando la etiqueta vX.Y.Z correspondiente a la punta de main. Usa un solo método.

El flujo prueba la aplicación, genera tres instaladores y comprueba SHA-256. Publica el borrador como Latest tras comprobar los archivos recibidos por GitHub. Finalmente descarga los archivos sin credenciales y compara su contenido. La web elige la versión publicada más alta, con preferencia por la estable en caso de empate.

Si falla una carga, revisa el borrador antes de reintentar. No reutilices etiquetas publicadas. Si falla la comprobación posterior a la publicación, revisa los enlaces y marca una versión anterior verificada como Latest si es necesario. Mantén los nombres definidos en website/release.json.
