# Sitio informativo de iClare Mail

La web pública está separada de las vistas de correo, el servidor, las cuentas y las credenciales. No hay registro, cobros, inferencia, seguimiento ni acceso a servicios de correo. La política de contenido permite consultar únicamente los metadatos del repositorio público en api.github.com. GitHub recibe la IP del visitante. El navegador omite credenciales y referente. Los enlaces a los productos abren sus sitios oficiales.

## Editar y verificar

Desde la raíz del repositorio, usa Node 24 y ejecuta lo siguiente.

```sh
npm ci
node website/build.mjs
CHROME="$(command -v chromium)" node website/check.mjs
python3 -m http.server 4145 --bind 127.0.0.1 --directory website/public
```

Abre http://127.0.0.1:4145/. Si tienes Google Chrome usa su ruta en CHROME. El generador crea index.html y en.html con enlaces relativos. Edita los textos de marketing en build.mjs, la interacción en public/site.js y los estilos en public/style.css. Guarda ambos HTML generados en el mismo cambio. La prueba monta las páginas bajo /iclare_mail/ para detectar rutas rotas.

## Publicación independiente

Solo se distribuye el contenido de website/public. El directorio no requiere Node ni compilación en el alojamiento. La rama gh-pages contiene solo esos archivos y tiene un historial independiente. La rama de desarrollo de la aplicación sigue privada. Para actualizar gh-pages después de revisar un cambio, ejecuta desde una revisión ya confirmada y verificada con Git.

```sh
git fetch origin gh-pages
tree=$(git rev-parse HEAD:website/public)
git ls-tree -r --name-only "$tree"
commit=$(git commit-tree "$tree" -p FETCH_HEAD -m "Update iClare Mail website")
git push origin "$commit:refs/heads/gh-pages"
```

La actualización no utiliza force push. Comprueba antes de publicar que el árbol solo incluye recursos públicos.

### Vercel

Importa el repositorio privado desde la rama de producción `main`. En Vercel selecciona **Other**, **Root Directory** `website/public` y **Output Directory** `.`. Deja vacíos **Build Command** e **Install Command**. Las páginas en español e inglés ya están generadas. La web no necesita variables de entorno ni acceso a credenciales del escritorio. Abre el dominio en la raíz para español y en `/en.html` para inglés.

Para un dominio personalizado, agrégalo en **Settings → Domains**. Copia el tipo, nombre y valor que indique Vercel para ese dominio en tu proveedor de DNS. Conserva los registros de correo existentes.

### GitHub Pages

En Settings → Pages, selecciona Deploy from a branch, gh-pages y /(root). Un administrador debe habilitar Pages para el repositorio privado y el plan de la cuenta debe admitirlo. GitHub mostrará la URL efectiva cuando se complete la publicación. Mantén el repositorio privado. Si el plan no admite Pages privado, hospeda los archivos estáticos por separado.

Para un dominio propio, verifica el dominio en GitHub, configura Custom domain en Pages y sigue los registros que indica GitHub para tu dominio. Para un subdominio el CNAME apunta a davidk2yoyo.github.io, sin protocolo ni ruta. Activa HTTPS cuando el certificado esté disponible. Si GitHub crea un archivo CNAME, conserva una copia idéntica en website/public antes del siguiente despliegue. No se ha fijado dominio.

### AWS

Puedes usar Amplify Hosting con despliegue manual del ZIP estático. index.html debe quedar en la raíz. En Amplify selecciona tu dominio y usa los registros que indique la consola. Otra opción es S3 privado con CloudFront, OAC, index.html como documento raíz y un certificado ACM para el dominio. No subas el resto del repositorio.

## Marcas y procedencia

El símbolo de Mail es provisional. El logo dorado de Innovaly se sirve sin modificar desde una copia de https://innovaly.solutions/LogoGold.png. El recurso 360.webp proviene de https://www.iclare360.com/iclare360-glass.webp. health-preview.svg es una interpretación provisional de la cruz con pulso visible en https://innovaly.solutions/images/products/iclare-health-agenda.png. El archivo oficial de iClare Salud queda pendiente. Ninguna captura ni datos clínicos se incluyen en el sitio. Sustituir por los originales aprobados antes de dar las marcas por definitivas. Los nombres y marcas no se relicencian. El cielo fue generado para esta web. El avión es una ilustración vectorial original.

Las tipografías locales son Inter de @fontsource-variable/inter 5.3.2 e Instrument Serif itálica latina de @fontsource/instrument-serif 5.3.1, sin modificar, OFL 1.1. El generador usa Tabler 3.61.0 de @iconify-json/tabler 1.2.54 (MIT). Textos de licencia en public/credits.txt. Inventario de esta distribución en sbom.json.


El conjunto de símbolos usa un subconjunto estático de @iconify-json/fluent-color 1.2.21 (MIT) para ilustrar acciones. Los logotipos de Gmail, Microsoft, OpenAI, Claude, Gemini y Ollama proceden de @iconify-json/logos 1.2.21 (CC0-1.0). OpenRouter y Nebius proceden de @lobehub/icons-static-svg 1.107.0 (MIT). Las marcas identifican compatibilidad en la app de escritorio. No implican patrocinio.


## Descargas y comunidad

Los iconos de GitHub, Windows, Apple y Linux Tux proceden del conjunto SVG Logos registrado en el inventario.

La web lee GitHub Releases al abrir cada página. Solo habilita archivos publicados con el nombre exacto de website/release.json y tamaño positivo. Los enlaces usan releases/latest/download y siguen la versión estable marcada Latest. Conserva los tres nombres para todas las versiones. Si falta uno, la web lo marca como próximo. Ante límites de la API anónima o errores de red, ofrece reintentar. El historial editorial de build.mjs se mantiene por separado.

### Publicación automática

Consulta [la guía de versiones](../distribution/README.md). El flujo Release prepara el código y los tres instaladores al crear una etiqueta estable privada.

### Alternativa manual

1. Usar el repositorio público davidk2yoyo/iclare-mail-free. Mantener privado iclare_mail. Subir únicamente el código revisado en un historial independiente. Comprobar que corresponde a la compilación. No copiar secretos ni referencias internas.
2. Desde la raíz privada, con Node 24 y GitHub CLI autenticado, elegir una ejecución exitosa de Desktop en main. Si cambió la aplicación, ejecutar Desktop de nuevo. Sustituir el número del ejemplo por la ejecución elegida.

```sh
node website/prepare-release.mjs stage ID_DE_EJECUCION
```

3. El comando deja tres paquetes internos en una carpeta temporal. Guardarlos fuera de Git y del sitio. Comprobar sistema, arquitectura, instalación y avisos de licencia, revisar la redistribución según LICENSE_POLICY.md y validar la firma de los paquetes finales. El script no firma ni certifica binarios. Si al firmar cambian los archivos, conservar los nombres exactos. Escribir notas públicas en notas.md sin datos internos.
4. Crear en el repositorio público la etiqueta estable de la versión de src-tauri/tauri.conf.json en el commit público correspondiente (por ejemplo v0.11.0). Para futuras versiones incrementar la versión antes de compilar. Reemplazar CARPETA por la ruta de los paquetes revisados.

```sh
node website/prepare-release.mjs check CARPETA
node website/prepare-release.mjs draft CARPETA notas.md
```

5. Revisar el borrador de GitHub Releases, sus tres adjuntos y SHA256SUMS.txt. Si falla la carga revisar y descartar cualquier borrador parcial antes de repetir. Marcar Set as the latest release, desmarcar pre-release y publicar solo tras la revisión. Probar los tres enlaces sin sesión y comparar los hashes. Para retirar una versión, marcar como Latest una anterior verificada que use los mismos nombres.

El sitio necesita un despliegue inicial con estos cambios. Las siguientes versiones no requieren cambios en Vercel ni tokens en la web.
