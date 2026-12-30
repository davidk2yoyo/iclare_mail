# iClare Mail · Seguimiento

Rama de revisión fix/desktop-super-mail desde 23e1f05. El documento vigente en el equipo es PROMPT_MAESTRO.md. Se conserva el archivo anterior local sin usarlo. Sin cuentas reales ni publicación.

## 1 · Bandeja

Implementado en escritorio para una cuenta IMAP seleccionada. Carpetas, selección y acciones, fecha contextual, búsqueda con filtros, conversaciones por identificador de la página activa, atajos, avisos y posponer. La vista móvil alterna lista y lectura. IMAP IDLE se combina con la actualización periódica. La caché cifrada de los últimos 100 mensajes expira en 24 horas. Se verificaron las 82 pruebas previas y dos nuevas con transporte ficticio. Deshacer movimientos depende de MOVE y la correspondencia de identificadores devuelta por el servidor. Pendiente validar avisos de WebView2, filtros y cortes con servidores reales. La búsqueda de archivos comprueba la estructura de mensajes multipart por página.

## 2 · Redacción

Ficticio y verificado. Recuperación de borrador en SQLite cifrado, referencias, adjuntos, cancelar antes de salir y una sola entrega incluso ante incertidumbre. La acción principal pasó de dos confirmaciones a Enviar y Deshacer, con confirmación ante riesgo. Guardado a los 500 ms, borradores hasta 14 días. Programar requiere la app abierta. Tras más de un minuto de retraso se recupera como borrador. Pendiente comprobar las políticas de copia en Enviados y límites de cada proveedor.

## 3 · Mis respuestas

Perfiles por cuenta, contacto, dominio y tipo. Ajustes cifrados y ocho versiones restaurables. Se verificó la prioridad, las variables, la restauración y una respuesta de vacaciones por remitente con bloqueo de listas y robots en simulación. Las sugerencias deterministas se pueden editar antes de usar la IA. La interpretación del estilo con modelos reales sigue pendiente. Los borradores preparados localmente pasan a Por aprobar.

## 4 · IA

runTask valida propuestas y limita la reparación a un intento. Permisos cifrados revocables en Mis respuestas. Catálogo público de Nebius consultado para [Lightning](https://nebius.com/models/nvidia/Nemotron-3_5-Lightning) y [Super VL](https://nebius.com/models/nvidia/Nemotron-3.5-Super-VL), sin solicitudes de pago. Análisis local de texto PDF en proceso de trabajo limitado, sin OCR. Resumen del hilo con hasta ocho mensajes de la página activa. El simulador de planificación ahora devuelve propuestas JSON válidas. Se comprueba aparte el rechazo de resultados inválidos.

## 5 · Agentes

Una entrada en la bandeja de escritorio. Las reglas y seguimientos anteriores conservan su almacenamiento y siguen accesibles. Flujos IMAP cifrados, revisión individual de cambios, extracción de PDF y recordatorio con exportación. El simulador produjo un solo borrador y un recordatorio, rechazó la instrucción en el correo y no repitió una escritura incierta. El seguimiento usa la marca de respuesta IMAP y el historial de respuestas locales entre 5 y 14 días. Otro cliente puede omitir esa marca. El informe de viernes reúne enlaces de la semana en la ventana actual. La actividad conserva un máximo de 250 registros por 14 días.

## 6 · Primer uso y Windows

Detección local de Gmail, iCloud, Yahoo y Outlook. OAuth con renovación y giro del token solo en el almacén cifrado de escritorio. Microsoft requiere retirada del consentimiento desde su portal. Icono de bandeja e inicio con Windows voluntario en el menú nativo. Copia limitada a ajustes de presentación. Sin instalación sobre el equipo del propietario. Queda pendiente el uso con proveedores reales.

## Revisión de integración

Se separó la vista de lectura en LiveReader. Las búsquedas con filtro de adjuntos conservan el cursor aun si la página filtrada queda vacía. La planificación asistida propone pasos de un vocabulario cerrado. Una propuesta nunca activa el agente. Pausar todo en una cuenta suspende los agentes, las reglas y la respuesta de ausencia. Las reglas antiguas se reanudan una a una. Se probó check:mail con 91 casos de Node y el recorrido de escritorio en Chrome. El instalador de Windows pasó el recorrido nativo.

## Resultado de Windows · 26 de diciembre de 2026

Código empaquetado en [85fac62](https://github.com/davidk2yoyo/iclare_mail/commit/85fac62193a75991da3a1c1e3d3fdc477132b40f). [Paquete x64](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52009503145/artifacts/17936296018) y [registro del trabajo de Windows](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52009503145/job/160808303111). [Verify](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52009503252) pasó en GitHub.

- Compilación y prueba del instalador, ventana nativa, servicio, cierre y desinstalación correctos. Reconocimiento Whisper con audio de referencia antes y después de instalar en CI. Defender no encontró amenazas en la carpeta preparada, el instalador o los ficheros instalados. SmartScreen depende del equipo y la reputación del editor. El instalador carece de firma de editor verificada.
- SHA-256 del ZIP `0921e14a0df53c98d3e6369b10fae330a491d1bdc7539cb4da0bc725b5675393`.
- SHA-256 del ejecutable `5EF0F83A3A0C7A9887AB05AA215792038B217ED2F990C032A60548CADD4A8B27`.
- Sin vulnerabilidades reportadas por npm audit. 80 firmas del registro y 38 certificaciones verificadas. Se añadió unpdf 3.1.0 MIT, con PDF.js 6.5.438 Apache-2.0. Avisos, inventario y SBOM actualizados. Vite advierte del tamaño del paquete principal, 680 kB antes de gzip.
- Migración adicional con SQLite temporal generado por el código 23e1f05. La nueva versión leyó los registros de IMAP y SMTP, firma, reglas, diario, clave de IA y selección de modelo. Sin cuentas personales.
- Teclado en escritorio con la paleta, búsqueda, atajos durante escritura, abrir, responder, guardar, probar la plantilla, salir y cambiar de sección. Galería local de 112 capturas y 18 enlaces a referencias en screens/Comparar.html. No se distribuyen las capturas de Mobbin.
- Rendimiento de la interfaz empaquetada en Chrome 159 sobre Windows 10.0.26300, Core i5-13500H, 32 GiB. Dos recargas con caché de 198 ms y 258 ms. Última medición con 5.000 filas simuladas, 50 páginas, percentil 95 de 125 ms por página y 7,1 ms entre cuadros. Ninguno de los 600 intervalos superó 50 ms. Esta medición excluye el arranque del ejecutable y la conexión al proveedor.
- Por validar con autorización real quedan la latencia del modelo, el micrófono del equipo, las alertas, el inicio con Windows y los servidores de cada proveedor. La evaluación automática usa transporte simulado, no servidores públicos ni claves reales. No se certificó conformidad AA completa. El propietario aporta registro y verificación OAuth y certificado de firma. No se instaló en el equipo del propietario, no se publicó ni se fusionó a main.

### Entrega local

Se descargó el artefacto 17936296018 y se comprobaron los dos SHA-256 anteriores. Solo contiene iClare-Mail-Setup.exe. No se ejecutó aquí. Se conservó la identificación de descarga de Internet para las protecciones de Windows. Los archivos locales de entrega se excluyen de Git.

- screens/Windows-0.19.0/iClare-Mail-Windows-0.19.0.zip
- screens/Comparar.html
- screens/Resultados.txt
- screens/Capturas-y-pruebas-0.19.0.zip

## 7 · Búsquedas guardadas

Se amplió la fase de correo de uso diario con búsquedas cifradas por cuenta y carpeta. Verificados el reinicio, aislamiento, borrado, validación de fechas y 16 capturas en screens/search. La consulta se ejecuta al seleccionarla y no guarda resultados ni cuerpos.

## 8 · Carpetas y correo diario · 0.20.0

Rama fix/desktop-folders. Fallos corregidos: las carpetas se pedían una sola vez y no aparecían si coincidían con la sincronización. Con varias cuentas la vista unificada no mostraba carpetas ni acciones. El aviso Deshacer desaparecía al cerrarse el mensaje y el correo recuperado no volvía a la lista. En Gmail no existía Archivar. Los mensajes archivados desde páginas anteriores seguían en pantalla. Cada clic abría una conexión nueva.

Verificado con un servidor IMAP en memoria y el cliente real, más un recorrido con dos cuentas en Chrome. Pendiente comprobar con el proveedor del propietario y probar el instalador de Windows de esta versión.

## 9 · Mejorar en español

Se reprodujo con texto ficticio el análisis en inglés que llegaba al editor. La acción ya pide una corrección breve en el idioma de la interfaz, sin incorporar firmas ni instrucciones del perfil. En español pide explícitamente español, incluso si el sistema operativo está en otro idioma. La preferencia explícita de inglés se conserva. Solo se admite una respuesta estructurada con un campo de texto. Se revisa completa antes de transmitirla al editor. El original se conserva hasta que la persona acepte. Si no hay corrección clara, se informa en lugar de mostrar una propuesta idéntica.

Verificado en Chrome con un modelo simulado, desde una respuesta en línea hasta aplicar la sugerencia sin enviar. Capturas en screens/mejorar. Se probaron el corte por longitud, explicaciones fragmentadas, el editor del dispositivo y un único intento de reparación local. No se repite una solicitud de pago. Falta evaluar el vocabulario del modelo instalado.

## 10 · Actividad de los agentes

Se guarda el lote antes de leer el primer mensaje. Se retoman solo lecturas pendientes, con identificación de la cuenta y del buzón. Se conserva la actividad pendiente al rotar el historial y se anuncia la saturación si las 250 plazas están protegidas. El usuario puede volver a intentar una lectura fallida. Las tareas de envío atrasadas vuelven a borradores con 14 días para recuperarlas. Pruebas simuladas de 32 llegadas, cierre, pausa, recuperación, recordatorio futuro, rotación y rechazo de una escritura incierta. Inspección de screens/agents en cuatro anchos y ambos temas.

## 11 · Facturas y documentos

El lector y el agente comparten comprobaciones de importes y fechas. Las diferencias y monedas conflictivas se marcan para revisión. Se permite revisar un PDF con texto, un TXT o un CSV UTF-8 también en carpetas. La autorización de IA para el cuerpo no autoriza adjuntos ni conversaciones. Se verificaron importes válidos, discrepancias y límites de archivo. Pruebas en Chrome con datos ficticios y capturas en screens/invoice.

## 0.20.0 · Verificación de la entrega del 27 de diciembre de 2026

La versión incorpora los cambios locales de carpetas encontrados en fix/desktop-folders, conservados en c61a0cb. El código del instalador está en 531eab1 en la rama de revisión fix/desktop-super-mail. No se ha publicado ni fusionado en main.

- Pasaron las 105 pruebas de check:mail, los recorridos de escritorio y carpetas, y las verificaciones adicionales de teclado y migración desde 0.18.0. Una repetición intermedia de Chrome cerró la página durante una petición. Se repitió el conjunto completo con resultado satisfactorio. El cambio 3f71e33 corrigió el doble de prueba web que convertía NDJSON a JSON y no simulaba el nuevo contrato de Mejorar. [Verificación web aprobada](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52114765632).
- Licencias correctas. Auditoría sin vulnerabilidades detectadas. npm verificó 80 firmas de registro y 38 certificaciones de procedencia. No hubo dependencias nuevas.
- La galería Comparar-0.20.0.html abre 176 capturas de la aplicación en 11 vistas. Se revisaron los cuatro anchos, ambos temas e idiomas. El resumen de factura se redujo para evitar repetir importes, con los datos de origen desplegables.
- En Chrome 159 en Windows 10.0.26300, Core i5-13500H y 32 GiB, recarga con caché en 224 ms. Con 5000 filas simuladas en 50 páginas, p95 de 148 ms por página y 7,2 ms entre cuadros. Ningún intervalo de los 600 medidos superó 50 ms. Se excluyen el inicio nativo y la demora del proveedor.
- Siguen pendientes la medición del modelo instalado y la validación del servidor, el micrófono y los avisos del equipo del propietario. No se usaron sus datos. La firma del editor y las aplicaciones OAuth requieren recursos del propietario.

### Windows x64

[Instalador 0.20.0](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52114529304/artifacts/17978920063) · [Registro de Windows](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52114529304/job/161144962146). El trabajo de Windows terminó bien. Se comprobó la instalación, el inicio y cierre de ventana y servicio, el almacén protegido, la voz con audio de referencia y la desinstalación. Defender no detectó amenazas en la carpeta de ejecución, el instalador ni la aplicación instalada en CI. El instalador no tiene certificado de firma de editor.

Se descargó el ZIP al equipo del propietario sin ejecutarlo. Se conservó la marca de Internet y se comprobaron ambos SHA-256 frente al registro de Windows.

- ZIP B3A0EC22CB6E30C7A364B7BBE3FAF7131B2FFA4466B0BF65DB90E99D6AC4F8B9
- EXE 44DEC48346DA9B5A2AB81E5403ECDFEEDE654C808396E4FF4C94A9F717CB2833
- screens/Windows-0.20.0/iClare-Mail-Windows-0.20.0.zip
- screens/Comparar-0.20.0.html
- screens/Resultados-0.20.0.txt
- screens/Capturas-y-pruebas-0.20.0.zip

## 12 · Revisión posterior al instalador 0.20.0

El instalador de 531eab1 no incluye estas correcciones: importes con porcentaje de IVA, descarte de textos legítimos que mencionan a un usuario y bloqueo de envío con [PENDING]. Se añadieron pruebas para los tres casos.

## Correo · pasos 1 y 2

Rama fix/desktop-correo desde origin/main 323bc0d. Se revisaron capturas en Mobbin y se documentó qué conservar y descartar en docs/correo-referencias.md. Antes de editar la aplicación se presentaron cinco propuestas de interfaz con datos ficticios. En la base se reprodujeron 16 ausencias visibles y tres fallos de contrato de carpetas, filtros y fragmentos.

La interfaz ofrece el selector compartido, creación al mover, V, menús de mensaje y carpeta, arrastre y selección con Mayús. Se verificó la reubicación de una subcarpeta con acentos en dos jerarquías y la retirada de una carpeta tras rescatar sus tres mensajes. El servidor vuelve a comprobar la lista de identificadores y el recuento antes de eliminar. La carpeta debe estar vacía y sin subcarpetas. El recorrido de dos cuentas pasó con el selector nuevo.

## Correo · paso 3

Filtros en la bandeja, Ajustes y el mensaje abierto. La revisión enlaza cuenta, condiciones, acciones, destino y conjunto de mensajes. Se probaron 106 coincidencias con marcado, etiqueta y traslado, deshacer individual, cambio de carpeta, mensajes futuros sin MOVE y corte de conexión tras el segundo lote. Los 108 mensajes del último caso siguieron presentes una sola vez tras dos sincronizaciones. Las reglas antiguas mantienen su aprobación individual. El primer recorrido web creó un filtro desde el mensaje y lo pausó. Solo se usaron cuentas ficticias.

## Correo · paso 4

Se añadieron búsqueda avanzada desde Todas las cuentas y accesos a coincidencias fuera de la bandeja. Se leen fragmentos de texto plano mediante PEEK por lotes. En una ventana estrecha, Carpetas abre un panel sin salir del lector. Los avisos flotan durante ocho segundos y Deshacer responde a Ctrl+Z.

La inspección visual detectó títulos partidos letra por letra en Mover y en el menú de carpetas, un botón de cierre demasiado ancho y demasiado espacio entre campos del filtro. Se aislaron los estilos de los diálogos y se compactaron campos y acciones. En 390 px la vista previa sigue a las condiciones y se llega a ella desplazándose. En 820 y 1000 px hay acceso directo a Carpetas desde el lector.

Base 323bc0d. 114 pruebas de Node aprobadas, incluidas 107 preexistentes. Se comprobó el reinicio con SQLite cifrado temporal, sin credenciales reales. Una interrupción simulada conservó los 108 mensajes únicos y pausó el filtro. Licencias correctas, cero vulnerabilidades notificadas por npm, 80 firmas de registro y 38 certificaciones verificadas. La compilación de Windows corresponde a la rama, sin incrementar versión ni publicar en main.

## 13 · IA fiable y agentes que leen · 0.21.0

Causa del texto pobre y de los errores: el espacio de respuesta se agotaba razonando, y las respuestas correctas se rechazaban si no llegaban en un formato exacto. Los agentes no llamaban a ningún modelo, solo rellenaban plantillas. Las tres cosas están corregidas.

Verificado con un proveedor simulado que razona, se corta y falla, y con un recorrido en Chrome que pulsa cada botón de IA. Pendiente comprobar la calidad y la latencia con la clave del propietario mediante **Probar todas las funciones**.

## 14 · Conversar con el correo · 0.22.0

Conversación seguida y resumen por grupos sobre las bandejas de todas las cuentas, hasta 100 encabezados recientes por cuenta. Verificado con un modelo simulado. Falta medir la calidad de la clasificación con el modelo del propietario.

Queda pendiente para una fase posterior de IA proponer carpetas, mover con una sola aprobación y deshacer, convertir esa organización en filtros y aprender de los cambios manuales.

## 15 · Integración de correo e IA · 0.23.0

El 28 de diciembre de 2026 se reunieron e4be90c (correo) y 4fcac25 (IA) en fix/desktop-integrado. La versión de revisión distingue este instalador de los anteriores. Las funciones de filtros y los agentes comparten el servicio de correo y conservan autorizaciones independientes.

Se verificaron 129 pruebas de Node, los recorridos de escritorio y carpetas y 15 tareas de IA simulada. En la prueba conjunta, un filtro movió un mensaje de una bandeja de 24 sin usar el proveedor de IA. El resumen posterior incluyó 23 mensajes, sin el asunto ni el texto del trasladado. La captura a 390 px agotó el tiempo en el primer recorrido. Al desactivar las animaciones durante la captura y separar su plazo del de las acciones se pudo revisar la pantalla. npm registró cero vulnerabilidades, 80 firmas y 38 certificaciones verificadas. Las pruebas no miden la latencia, la disponibilidad ni la calidad de una cuenta de IA real.

## 16 · Bandeja y descargas · 0.23.1

28 de diciembre de 2026. Rama de revisión `fix/desktop-lectura`, basada en la integración 8371df7. En la captura de 1234 × 647 con dos cuentas ficticias se ven cinco mensajes completos donde antes cabían dos. Hay controles para plegar carpetas, lista, adjuntos y asistente. La actualización sigue accesible en lectura.

El aviso de guardado en Windows espera el resultado de WebView2. En Chrome se verificaron descargas de archivos ficticios y se simularon los eventos de Windows, incluidos cancelación y nombre duplicado. Falta comprobar el resultado con una descarga interactiva en la aplicación instalada.

[Desktop 52341627057](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52341627057) compiló 3a3485d en Windows, Linux y macOS. [Verify](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52341627234) pasó. En el equipo temporal de Windows se verificaron instalación, servicio local, apertura, cierre y desinstalación. Defender no detectó amenazas en la distribución, el instalador ni los archivos instalados.

- [ZIP de Windows](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52341627057/artifacts/18068079980) · SHA-256 `c28db18dd99f9f214fec32b625a244b70a07c3cd0a5be1ed21f036c4f897be40`
- iClare-Mail-Setup.exe · SHA-256 `fc1893673e54168a3bda8f1dbde05c945efb01959265fe2a1e9aeea9ae37ab9f`

La verificación local pasó las 129 pruebas y los recorridos de cuentas, carpetas e IA (15 tareas con datos ficticios). También se comprobó que la barra de carpetas mantiene su estado al recargar, que la lectura ampliada permite sincronizar y que el botón de recarga se ve a 390, 820, 1000 y 1081 px. Capturas en español e inglés y revisión de los temas claro y oscuro. La comprobación de licencias no cambió el inventario de npm. La auditoría de npm registró cero vulnerabilidades, 80 firmas válidas y 38 certificaciones.

## 17 · Clara y MCP · 0.24.0

La rama fix/desktop-clara parte de 8371df7. Añade las herramientas comunes, Clara, la ordenación automática y el acceso para otras IA. Se verificaron 139 pruebas de Node y los recorridos de escritorio, carpetas e IA con correos y proveedores ficticios. Queda fuera la comprobación con cuentas, modelos y clientes MCP reales.

## 18 · Una sola configuración de IA · 0.25.0

La rama fix/desktop-clara reúne 0.23.1 y 0.24.0. Los ajustes de IA quedan en un único lugar y las dos ventanas anteriores salen de la aplicación. La demo web las conserva. Se comprobó con datos ficticios que una regla de una versión anterior sigue activa tras reiniciar y se puede pausar desde Filtros. Queda fuera la comprobación con cuentas y modelos reales.

## 19 · Clara junto al correo · 0.26.0

La rama de revisión `fix/desktop-clara-panel` parte de `origin/main` en 6e4b03d. Incluye las integraciones de Clara y los ajustes de IA de 0.25.0, además de la lectura y las descargas de 0.23.1.

El chat presenta títulos, negritas, listas y viñetas sin interpretar HTML. Se puede minimizar sin perder el texto pendiente. En escritorio deja a la vista el correo y en ventanas estrechas se recoge desde abajo. Los colores y logos identifican cada cuenta. Mis carpetas se pliega debajo de Entrada y mantiene la estructura del servidor.

Se verificaron 139 pruebas automatizadas, el recorrido de cuentas y carpetas y 15 tareas de IA con proveedores simulados. El chat conservó el texto al minimizar, pudo abrir un mensaje y un borrador sin ocultarse en escritorio y dejó las etiquetas HTML como texto. El logo persistió tras recargar y se pudo retirar. Se rechazó un SVG. En una ventana estrecha una regla global ocultaba el panel de Clara. Se corrigió y se verificó su visibilidad a 390 px. Se revisaron capturas claras y oscuras con datos ficticios de ambas versiones.

En Chrome local, con 5.000 mensajes ficticios repartidos en 50 páginas, la primera fila se hizo visible en 857 ms. El percentil 95 de cambio de página fue 447 ms. Los 600 intervalos de animación medidos tuvieron un percentil 95 de 27,7 ms y tres superaron 50 ms. Estas cifras no miden el servicio del proveedor de correo ni la latencia de la IA. npm registró cero vulnerabilidades, 80 firmas verificadas y 38 certificaciones. No se añadieron dependencias.

[Verify](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52381968955) pasó para 9213f02. En la [compilación de Windows](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52381968910/job/162189575470), el primer intento se interrumpió al actualizar las firmas de Defender con el error 0x80070652. El reintento con el mismo código y los mismos controles pasó. Defender no detectó amenazas en la distribución, el instalador ni los archivos instalados. Se verificaron la instalación, el inicio de la ventana y el servicio local, el cierre y la desinstalación en el equipo temporal de GitHub.

- [ZIP de Windows 0.26.0](https://github.com/davidk2yoyo/iclare_mail/actions/runs/52381968910/artifacts/18106752940) · SHA-256 `36dfaabd1208c099a57b7353679db0a52e5a8db9806d1494327f6302210d227e`
- iClare-Mail-Setup.exe · SHA-256 `4008d01892776cd539ee6ba92689644711fccaaf2c4c1e5b448a72dca2458e39`

## 20 · Correo guardado y ventana nueva · 0.27.0

La rama `fix/desktop-local-mail` parte de `fix/desktop-clara-panel` en 6d34908 e incluye todo su trabajo.

Las listas y los textos recientes de las cuentas IMAP guardadas se copian cifrados en el equipo. Con un servidor simulado que tarda 2,5 segundos, una carpeta apareció en menos de 0,3 segundos y un mensaje en menos de 0,2. Con 5.000 mensajes guardados, leer la lista tardó 4 ms y buscar en todos los textos 285 ms. Son medidas con datos ficticios en un equipo.

La revisión encontró y corrigió un fallo al leer facturas en PDF, texto oscuro en botones azules y nombres de carpeta superpuestos. Se verificaron 152 pruebas automatizadas, los recorridos de cuentas, carpetas, correo guardado e IA, y las galerías en español e inglés, claro y oscuro, de 390 a 1600 px. Queda fuera la comprobación con cuentas reales.

## 21 · Automatizaciones dibujadas · 0.36.0

La rama `fix/desktop-visual-automations` partió de `fix/desktop-035` en 15d154b. Las dos están en `main` y se publicaron en la beta 0.36.0 para Windows y Linux, compilada en e299df6.

El formulario de agentes tenía tres problemas: no respetaba el orden que mostraba, una plantilla se aplicaba a todos los correos sin decirlo y al crear desde una frase se perdían el día y la hora. Ahora hay una sola pantalla y el motor ejecuta lo que se dibuja.

El recorrido nuevo encontró que un PDF dañado detenía la automatización completa. Se corrigió. Se comprobaron las pruebas automáticas y los recorridos de ventana con datos ficticios, en claro, oscuro y ventana estrecha. Queda fuera la comprobación con cuentas y modelos reales.
