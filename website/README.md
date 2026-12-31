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

### Capturas de la aplicación

Las imágenes `shot-*.webp` y `og-*.jpg` salen de la ventana real con correos inventados, en español e inglés, claro y oscuro. Para rehacerlas compila el escritorio con `npm run build:desktop` y ejecuta `node scripts/web-shots.mjs` con CHROME. El correo de ejemplo está en `scripts/web-scene.mjs`.

### Buscadores y asistentes de IA

`build.mjs` escribe el título, la descripción, la dirección canónica, los idiomas, los datos estructurados, `robots.txt`, `sitemap.xml` y `llms.txt` a partir de los mismos textos de la página. Cambia `updated` cuando cambie el contenido. Nombra solo los sistemas que se pueden descargar en la descripción, las preguntas y `operatingSystem`. Los textos que incluyen Mac deben llegar a main junto con la beta que trae su instalador. Con un dominio propio cambia `site` en `build.mjs` y la dirección en `site.js`. No añadas valoraciones, cifras ni respuestas que no estén a la vista: `check.mjs` lo comprueba con las preguntas frecuentes. Los buscadores deciden cuándo leer la página. Para pedirlo, registra la dirección en Google Search Console y Bing Webmaster Tools y envía `sitemap.xml`.

## Publicación independiente

Solo se distribuye el contenido de website/public. El directorio no requiere Node ni compilación en el alojamiento. La rama gh-pages contiene solo esos archivos y tiene un historial independiente. Para actualizar gh-pages después de revisar un cambio, ejecuta desde una revisión ya confirmada y verificada con Git.

```sh
git fetch origin gh-pages
tree=$(git rev-parse HEAD:website/public)
git ls-tree -r --name-only "$tree"
commit=$(git commit-tree "$tree" -p FETCH_HEAD -m "Update iClare Mail website")
git push origin "$commit:refs/heads/gh-pages"
```

La actualización no utiliza force push. Comprueba antes de publicar que el árbol solo incluye recursos públicos.

### Vercel

Importa el repositorio desde la rama de producción `main`. En Vercel selecciona **Other**, **Root Directory** `website/public` y **Output Directory** `.`. Deja vacíos **Build Command** e **Install Command**. Las páginas en español e inglés ya están generadas. La web no necesita variables de entorno ni acceso a credenciales del escritorio. Abre el dominio en la raíz para español y en `/en.html` para inglés.

Para un dominio personalizado, agrégalo en **Settings → Domains**. Copia el tipo, nombre y valor que indique Vercel para ese dominio en tu proveedor de DNS. Conserva los registros de correo existentes.

### GitHub Pages

En Settings → Pages, selecciona Deploy from a branch, gh-pages y /(root). GitHub mostrará la URL cuando se complete la publicación.

Para un dominio propio, verifica el dominio en GitHub, configura Custom domain en Pages y sigue los registros que indica GitHub para tu dominio. Para un subdominio el CNAME apunta a davidk2yoyo.github.io, sin protocolo ni ruta. Activa HTTPS cuando el certificado esté disponible. Si GitHub crea un archivo CNAME, conserva una copia idéntica en website/public antes del siguiente despliegue. No se ha fijado dominio.

### AWS

Puedes usar Amplify Hosting con despliegue manual del ZIP estático. index.html debe quedar en la raíz. En Amplify selecciona tu dominio y usa los registros que indique la consola. Otra opción es S3 privado con CloudFront, OAC, index.html como documento raíz y un certificado ACM para el dominio. No subas el resto del repositorio.

## Marcas y procedencia

El símbolo de Mail es provisional. El logo dorado de Innovaly se sirve sin modificar desde una copia de https://innovaly.solutions/LogoGold.png. El recurso 360.webp proviene de https://www.iclare360.com/iclare360-glass.webp. health-preview.svg es una interpretación provisional de la cruz con pulso visible en https://innovaly.solutions/images/products/iclare-health-agenda.png. El archivo oficial de iClare Salud queda pendiente. Las capturas son de iClare Mail con correos inventados. No se incluyen datos clínicos. Sustituir por los originales aprobados antes de dar las marcas por definitivas. Los nombres y marcas no se relicencian. El cielo fue generado para esta web. El avión es una ilustración vectorial original.

Las tipografías locales son Inter de @fontsource-variable/inter 5.3.2 e Instrument Serif itálica latina de @fontsource/instrument-serif 5.3.1, sin modificar, OFL 1.1. El generador usa Tabler 3.61.0 de @iconify-json/tabler 1.2.54 (MIT). Textos de licencia en public/credits.txt. Inventario de esta distribución en sbom.json.


El conjunto de símbolos usa un subconjunto estático de @iconify-json/fluent-color 1.2.21 (MIT) para ilustrar acciones. Los logotipos de Gmail, Microsoft, OpenAI, Claude, Gemini y Ollama proceden de @iconify-json/logos 1.2.21 (CC0-1.0). OpenRouter y Nebius proceden de @lobehub/icons-static-svg 1.107.0 (MIT). Las marcas identifican compatibilidad en la app de escritorio. No implican patrocinio.


## Descargas y comunidad

Los iconos de GitHub, Windows, Apple y Linux Tux proceden del conjunto SVG Logos registrado en el inventario.

La portada, Descargas y Novedades leen la misma lista pública de GitHub Releases al entrar y al volver a una pestaña después de cinco minutos. Entre las 30 publicaciones recientes se elige la mayor versión numérica con un instalador válido. Se aceptan betas `beta-X.Y.Z` marcadas como preliminares y estables `vX.Y.Z`. A igualdad de versión gana la estable. Cada enlace apunta a la etiqueta exacta. Una plataforma sin paquete aparece como no disponible. Si GitHub falla se ofrece reintentar y el enlace al historial.

Las notas en español e inglés se leen como texto plano desde la primera línea después de `## Español` y `## English`. El sitio muestra las tres versiones más recientes con archivos compatibles. No se ejecuta HTML procedente de las notas.

### Publicación automática

Consulta [la guía de versiones](../distribution/README.md). La web usa los instaladores publicados en davidk2yoyo/iclare_mail. Despliega website/public una vez al cambiar los enlaces. Las versiones posteriores no requieren tokens ni cambios en Vercel.
