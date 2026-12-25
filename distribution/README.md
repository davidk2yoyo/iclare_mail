# Publicar iClare Mail

La aplicación, la web y [GitHub Releases](https://github.com/davidk2yoyo/iclare_mail/releases) viven en el mismo repositorio. GitHub proporciona un token temporal para cada ejecución. No se necesitan claves personales.

1. En main actualiza la versión de escritorio en src-tauri/tauri.conf.json, Cargo.toml y Cargo.lock, y las novedades en distribution/notes.md. Revisa las licencias, los avisos y el estado de las firmas. Las compilaciones actuales no tienen firma del editor ni notarización de Apple.
2. En [Actions → Release](https://github.com/davidk2yoyo/iclare_mail/actions/workflows/release.yml) pulsa **Run workflow** y elige **main**. Deja la casilla desmarcada para ensayar sin publicar.
3. Cuando el repositorio sea público y hayas aprobado la distribución, marca **Publicar esta versión de main para descarga gratuita** y ejecuta el flujo. GitHub creará la etiqueta a partir de la versión de escritorio. También puedes publicar enviando la etiqueta vX.Y.Z correspondiente a la punta de main. Usa un solo método.

El flujo prueba la aplicación, genera tres instaladores y comprueba SHA-256. Publica el borrador como Latest tras comprobar los archivos recibidos por GitHub. Finalmente descarga los archivos sin credenciales y compara su contenido. Los enlaces de la web siguen Latest sin redesplegar por cada versión.

Si falla una carga, revisa el borrador antes de reintentar. No reutilices etiquetas publicadas. Si falla la comprobación posterior a la publicación, revisa los enlaces y marca una versión anterior verificada como Latest si es necesario. Mantén los nombres definidos en website/release.json.
