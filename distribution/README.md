# Versiones de escritorio

## Configuración única

1. Fusiona los cambios en main del repositorio privado y despliega website/public una vez. La web consulta la última versión pública sin credenciales.
2. En https://github.com/settings/personal-access-tokens/new crea un token de acceso específico con fecha de vencimiento, propietario davidk2yoyo y acceso únicamente a iclare-mail-free. En Repository permissions habilita Contents con Read and write. Metadata queda en lectura. No concedas acceso al repositorio privado ni permisos de workflows.
3. En https://github.com/davidk2yoyo/iclare_mail/settings/secrets/actions guarda el valor como PUBLIC_RELEASE_TOKEN. No lo pegues en chats, archivos o Vercel. Renuévalo antes de vencer. Limita la creación de etiquetas v* a los responsables de versiones mediante reglas de GitHub.
4. Para el flujo inverso, en el repositorio privado abre Settings → Actions → General → Workflow permissions. Habilita Allow GitHub Actions to create and approve pull requests si la organización lo permite. El flujo únicamente abre borradores para revisión. No requiere activar permisos generales de escritura.
5. En Actions → Release → Run workflow, elige main para ensayar. La ejecución manual valida, compila y prepara la copia sin publicar. Comprueba los tres artefactos, licencias, avisos, firmas y política de distribución antes de autorizar una versión. Las compilaciones actuales carecen de firma del editor y notarización. Si se requiere firma, añade primero el proceso de firma y validación. SHA-256 no sustituye una firma.

## Publicar

Una etiqueta estable privada es una orden de publicación pública. Usa solo un commit revisado de main. Actualiza la versión en src-tauri/tauri.conf.json, Cargo.toml y Cargo.lock, y el texto público distribution/notes.md. Revisa distribution/files.txt. Examina cambios sensibles incluso dentro de archivos ya aprobados. El detector automático de secretos puede omitir información privada. No añadas archivos internos.

Tras aprobar la distribución, etiqueta el mismo commit ensayado. Ejemplo para la primera versión si sigue siendo 0.11.0.

```sh
git fetch origin main
git tag v0.11.0 origin/main
git push origin refs/tags/v0.11.0
```

Release comprueba la versión, pruebas y licencias. Desktop genera un instalador NSIS de Windows x64, un paquete macOS Apple Silicon y un paquete Ubuntu 24.04 amd64. Los dos últimos requieren Node.js 24 externo. En Linux instalar nodejs mediante un repositorio compatible con esa versión. En Mac debe estar en /usr/local/bin o /opt/homebrew/bin.

El flujo crea un commit en un clon del repositorio público usando únicamente archivos permitidos y metadatos públicos. Las referencias privadas nunca se envían. Se prepara un borrador con los instaladores y SHA256SUMS.txt. Se comparan los resúmenes de GitHub, se publica como Latest y se vuelven a descargar y comparar los archivos anónimamente. La web sigue Latest. Espera a que termine cada versión antes de lanzar la siguiente.

Si falla tras subir el código, el commit ya será público. Revisa cualquier borrador parcial antes de reintentar. Si ya está publicada, comprueba los enlaces y revierte Latest a una versión válida si es necesario. No reutilices etiquetas publicadas. Corrige en una nueva versión.

## Cambios de la comunidad

Cada día a las 06:23 UTC y bajo demanda se comparan los archivos permitidos de main público contra la última etiqueta estable o el primer commit. Los cambios compatibles generan una propuesta privada. GitHub puede omitir CI en PR creadas con GITHUB_TOKEN. Revisa y prueba antes de fusionar. Si ambas ramas cambiaron el mismo archivo, se detiene la sincronización. Integra primero la versión pública y prepara los cambios privados después de sincronizar. Los archivos nuevos, eliminaciones, cambios de permisos especiales y divergencias en metadatos npm requieren reconciliación manual. Las instrucciones internas, los flujos de CI y la web no se replican.

Para verificar desde una copia privada limpia con Git, Bash, Python 3 y Node 24 usa `bash distribution/test.sh /ruta/al/clon-publico` antes de crear la etiqueta. Ejecuta también `CHROME=/usr/bin/chromium node website/check.mjs`. Las pruebas de sincronización usan clones temporales sin push.
