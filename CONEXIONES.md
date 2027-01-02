# Conexiones de correo e IA en iClare Mail

## Herramientas para Clara

1. Abre **Ajustes → IA → Herramientas** y pulsa el servicio. Se abre su página en tu navegador. Entra allí y vuelve a iClare Mail.
2. Si el servicio no está en la lista, pulsa **Otro servicio**. Escribe el nombre, su dirección MCP y la clave, si te dio una. Si pide la clave en otra cabecera, ponla en **Avanzado**.
3. Slack, HubSpot, Asana y GitHub no admiten el registro automático. Slack, HubSpot y Asana piden registrar antes una aplicación en su web: usa la dirección de retorno que muestra iClare Mail y pega el Client ID y el secreto en la propia aplicación. GitHub admite además un token personal en el campo de la clave, con la dirección `https://api.githubcopilot.com/mcp/`.
4. **Un programa de este equipo** ejecuta un servidor MCP local, por ejemplo con `npx`. Necesita que Node.js u otro programa ya esté instalado. Tiene los mismos permisos que tu usuario: conecta solo los de confianza.
5. En cada herramienta elige **Preguntarme antes**, **Sin preguntar** (solo las que declaran que únicamente consultan) o **No usar**.
6. Pídeselo a Clara en el chat. Las automatizaciones no usan herramientas de fuera.

Direcciones comprobadas el 31 de diciembre de 2026 sin iniciar sesión. Falta probar cada servicio con una cuenta real.

## 0.34.0 · IA por cuenta en escritorio

1. Abre **Ajustes → IA → Configurar IA para** y comprueba la dirección. Las cuentas existentes siguen usando el perfil compartido del equipo. Si lo editas, el cambio afecta a todas las cuentas que lo usan.
2. Antes de introducir una clave exclusiva pulsa **Crear perfil propio** y confirma la dirección. Revisa que aparezca **Perfil propio**. Selecciona modelo y dictado, ajusta el límite diario y guarda. El límite cuenta las solicitudes de este perfil. El proveedor puede aplicar otros límites y costes.
3. Cambia de cuenta y verifica su perfil. Vuelve al primer buzón y revisa los permisos de Clara. En **Automatizaciones** abre y guarda de nuevo las que usan IA tras un cambio de perfil o de configuración. Las acciones que ya necesitan revisión siguen pendientes.
4. **Usar perfil compartido** elimina el perfil propio tras confirmar. Desconectar también lo elimina. Conserva una copia segura de tus claves fuera de la aplicación.

La persistencia del perfil propio requiere una cuenta guardada y el almacén protegido de Windows. En una sesión temporal, las claves propias se pierden al salir. Si decides guardar esa cuenta más tarde, tendrás un perfil propio vacío y deberás configurar sus claves otra vez. En **Otras IA**, el servidor MCP sigue siendo una opción del equipo.

## 0.33.0 · Probar dos cuentas en Windows

Usa Windows 10 u 11 x64. Cierra la versión anterior desde el icono junto al reloj con **Salir**. Comprueba el SHA-256 del instalador con PowerShell y compáralo con el de la compilación que descargaste.

```powershell
Get-FileHash .\iClare-Mail-Setup.exe -Algorithm SHA256
```

El instalador de prueba todavía no tiene firma de editor. Si el hash difiere o Windows bloquea el archivo, detente. Tras instalar, confirma **0.33.0** en Ajustes. La versión de prueba procede de GitHub Actions y puede ser más reciente que la versión estable.

### Gmail con IMAP

1. En tu [cuenta de Google](https://myaccount.google.com/security) activa la verificación en dos pasos. Si tienes acceso a [Contraseñas de aplicaciones](https://myaccount.google.com/apppasswords), crea una exclusiva para iClare Mail. Escríbela únicamente dentro de la app de escritorio. No uses tu contraseña habitual. Algunas organizaciones y cuentas con protección avanzada no ofrecen esta opción. Consulta al administrador o usa OAuth si está configurado. No reduzcas las protecciones de la cuenta.
2. En **Ajustes → Cuentas** añade la dirección y pulsa **Detectar proveedor**. Elige IMAP para probar automatizaciones de llegada. Confirma `imap.gmail.com`, puerto `993` con TLS, y usa el correo completo como usuario. Si quieres enviar, marca **Configurar envío (opcional)** y revisa `smtp.gmail.com` con `465` (TLS) o `587` (STARTTLS). Reutiliza la contraseña de aplicación solo si ambos servidores son de Google.
3. Autoriza cada destino y pulsa **Probar conexión**. La prueba autentica con los servidores autorizados. No registra la cuenta, no descarga correos y no envía mensajes. Si falla SMTP, puedes desactivar la salida y probar solo la recepción. Si el servidor rechaza la clave comprueba la dirección y que se permita el acceso por ese protocolo.
4. Si solo vas a probar durante esta sesión, desmarca **Guardar la cuenta en este equipo** antes de guardar la recepción. En Windows una cuenta IMAP guardada puede activar la copia cifrada de listas y texto reciente. Revisa el límite, las fechas y la pausa en **Ajustes → Correo guardado**. La prueba de conexión termina antes de este paso.

Con contraseña de aplicación no necesitas Google Cloud Console. La opción de escritorio con OAuth y almacén protegido habilita IMAP y SMTP como se detalla abajo.

### Segunda cuenta y Clara

1. Añade otra cuenta IMAP con la configuración de su proveedor. Pon un color diferente a cada buzón. Elige la primera dirección en el selector superior.
2. Empieza con correos de prueba sin datos sensibles. En **Automatizaciones** pulsa **Empezar de cero**, añade una pregunta por **Asunto** con una frase única, por ejemplo `Prueba Clara 036`, y en **Sí** añade **Destacarlo**. Deja marcado **Preguntarme antes**.
3. Envía un mensaje con esa frase desde la segunda cuenta a la primera. Sincroniza y verifica en **Aprobaciones** el asunto y la cuenta. Cambia de buzón antes de aprobar y confirma que la misma propuesta no aparece allí. Vuelve a la primera cuenta, aprueba, comprueba la estrella en el proveedor y usa **Deshacer** en Actividad.
4. Para probar el chat configura **Ajustes → IA** y verifica el modelo. Los permisos de Clara son independientes por buzón. El proveedor y la clave de IA pertenecen al perfil del dispositivo. Revisa los datos solicitados antes de permitir una consulta externa.
5. Si un filtro iba a mover el mismo mensaje, el contador en **Filtros** indica que está esperando a una automatización. Resuelve la tarea y sincroniza de nuevo. La regla vuelve a comprobar el mensaje si aún está en Entrada. La ejecución requiere la app abierta o en segundo plano.
6. Al terminar, elimina la regla de prueba. Desconecta recepción y salida si ya no las necesitas. Para revocar la contraseña de aplicación, elimínala también en Google.

Si algo falla, anota la versión, el protocolo, el puerto y el error visible. Oculta direcciones, asuntos y claves antes de compartir capturas.

## Windows 0.19.0

El inicio con Windows se activa en el menú del icono de iClare Mail junto al reloj. Elige **Ocultar** para que continúen las automatizaciones. **Salir** interrumpe los procesos. Desactiva el inicio automático antes de desinstalar si lo habías habilitado. Las preferencias de presentación se exportan en **Ajustes → Privacidad**. En **Mis respuestas → Historial y copia** puedes exportar los perfiles y plantillas por separado. El archivo puede contener datos de negocio.

## Registro de Google y Microsoft para el escritorio

El servicio de escritorio con almacén protegido y configuración manual usa el navegador del sistema y un código de un solo uso con PKCE. El retorno local es `http://127.0.0.1:4198/api/mail/callback`. Mantén los valores fuera del repositorio, las variables VITE, los registros y las capturas.

En **Ajustes → Cuentas → Añadir cuenta** elige Google o Microsoft y abre **Tengo mi propio registro**. Introduce el ID de cliente y, en Google, el secreto del cliente. **Guardar en este equipo** cifra los datos y los aplica en el momento. La pantalla confirma que están guardados sin volver a mostrarlos. **Quitarlo** recupera la configuración de fábrica de ese proveedor. Sin registro puedes usar una contraseña de aplicación.

Las variables de entorno que se indican a continuación son opcionales. Si quieres usarlas como valores de fábrica, configúralas en el entorno privado del proceso antes de iniciar iClare Mail.

### Google

1. Crea un proyecto en Google Cloud para el entorno de prueba. En **APIs y servicios → Biblioteca** habilita Gmail API para consultar el perfil y Google Calendar API si vas a probar el calendario.
2. En **Google Auth Platform → Branding** registra el nombre, contacto y dominio de la aplicación. En **Audience** elige el público. Para pruebas externas añade solo usuarios de prueba. Sigue la [guía de consentimiento de Google](https://developers.google.com/workspace/guides/configure-oauth-consent).
3. En **Data Access** declara `https://mail.google.com/`. Google requiere este permiso para [IMAP y SMTP con XOAUTH2](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol). Abarca todo el buzón, incluida la eliminación permanente. Las acciones de la aplicación siguen necesitando sus propias aprobaciones.
4. Para la opción de calendario añade [los permisos de Calendar](https://developers.google.com/workspace/calendar/api/auth) `https://www.googleapis.com/auth/calendar.calendarlist.readonly` y `https://www.googleapis.com/auth/calendar.events`. Se solicitan al ampliar el acceso al calendario de la misma cuenta.
5. En **Clients → Create client** elige **Desktop app**. Usa el [retorno local para aplicaciones instaladas](https://developers.google.com/identity/protocols/oauth2/native-app) que admite este tipo de cliente. Configura `ICLARE_GOOGLE_ID` e `ICLARE_GOOGLE_SECRET` con los datos del [cliente de escritorio](https://developers.google.com/workspace/guides/create-credentials). Una aplicación instalada se considera cliente público.

Para distribución externa, el [permiso completo de correo es restringido](https://developers.google.com/workspace/gmail/api/auth/scopes). Salvo excepción aplicable, prepara la verificación de marca y de permisos restringidos de Google. Verifica el dominio, publica la página de la aplicación y la política de privacidad, explica por qué se necesitan ambos protocolos, justifica cada permiso y prepara un vídeo del consentimiento y las funciones que lo usan. Incluye el tratamiento de datos por servicios externos, también la IA opcional. Si se almacenan o transmiten datos restringidos mediante servidores de terceros, Google exige una evaluación de seguridad periódica. Revisa [los requisitos y excepciones de Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) antes de distribuir.

### Microsoft

1. En **Microsoft Entra ID → App registrations → New registration** registra iClare Mail. Para admitir Outlook.com y Microsoft 365 elige cuentas de cualquier directorio y cuentas personales de Microsoft. El servicio usa la autoridad `common`. Consulta el [registro de aplicaciones](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app).
2. En **Authentication** agrega la plataforma **Mobile and desktop applications** como cliente público. Registra la URL local completa indicada arriba. Para HTTP con `127.0.0.1`, Microsoft indica modificar el manifiesto cuando el portal no admite esa dirección. Conserva la ruta y el tipo de cliente público según la [guía de redirecciones](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url).
3. En **API permissions → Add a permission** configura permisos delegados. En **Office 365 Exchange Online** elige `IMAP.AccessAsUser.All` y `SMTP.Send`. En **Microsoft Graph** elige `User.Read` para identificar la cuenta y `offline_access` para renovar. Añade `Calendars.ReadWrite` para el calendario opcional. Comprueba con el administrador que el buzón admite [IMAP y SMTP AUTH con OAuth](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth). Respeta las políticas de la organización.
4. Configura `ICLARE_MICROSOFT_ID` con **Application (client) ID**. El [flujo de código con PKCE](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) permite consentir varios recursos. Cada pase de acceso sirve para un recurso. El servicio [renueva](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens) los de Exchange y Graph por separado con la misma autorización.

### Comprobación y retirada

Con una cuenta de prueba confirma que aparecen recepción IMAP y salida SMTP una sola vez. Comprueba la sincronización y vuelve a entrar con la misma dirección. Solicita el calendario por separado y comprueba que rechazarlo deja el correo operativo. Si el proveedor retira el acceso, vuelve a autorizar la cuenta. Para desconectarla por completo quita ambas conexiones y revisa los permisos concedidos en el proveedor. La renovación se conserva cifrada en el equipo.

El servicio solicita una decisión sobre avisos antes de escribir en un calendario. Microsoft puede [avisar a los asistentes al eliminar una reunión](https://learn.microsoft.com/en-us/graph/api/event-delete?view=graph-rest-1.0). Se bloquea esa operación sin permiso para avisar. En Google, [omitir los avisos](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) puede impedir que los invitados externos reciban los cambios.

### Copia local del calendario conectado

Tras autorizar el calendario, el escritorio guarda en el equipo una copia cifrada de los 45 días anteriores y los 120 siguientes. Se actualiza cada cinco minutos y después de cada cambio. Por cuenta se conservan hasta 40 calendarios y 4000 eventos, con un máximo de 8 MB de datos de eventos. Si se alcanza el límite, la disponibilidad puede quedar incompleta. Al quitar la cuenta de lectura se retira su copia.

Sin conexión o con el acceso caducado se puede consultar la última copia. Los cambios requieren conexión. Ocultar un calendario lo quita de la vista y conserva sus avisos y horas ocupadas. Las series se editan por ocurrencia. Deshacer está disponible para cambios personales sencillos sin invitados, mientras la versión siga siendo la misma. Al deshacer una eliminación se crea un evento nuevo con los datos de la cita.

Los recordatorios y vencimientos personales guardan su tipo y estado de finalización mediante [propiedades privadas de Google](https://developers.google.com/workspace/calendar/api/guides/extended-properties) o [propiedades extendidas de Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/singlevaluelegacyextendedproperty-get?view=graph-rest-1.0). Esas propiedades no incluyen el correo de origen.

## Escritorio

### Windows 10 y 11 de 64 bits (x64)

1. En [GitHub Releases](https://github.com/davidk2yoyo/iclare_mail/releases) abre la versión estable marcada como Latest.
2. Descarga **iClare-Mail-Setup.exe** y comprueba su hash con SHA256SUMS.txt.
3. Abre **iClare-Mail-Setup.exe** con doble clic, elige **Español** y sigue el asistente. El instalador incluye su propia copia de Node. Puede requerir Internet para descargar WebView2 de Microsoft si falta en el equipo.
4. Abre **iClare Mail** desde Inicio y entra en **Cuentas**. Para quitar la aplicación, ve a **Configuración → Aplicaciones → Aplicaciones instaladas**.

Esta compilación interna aún carece de firma digital del editor. Si Windows la bloquea, detén la instalación y conserva el mensaje de seguridad. Mantén libre el puerto 4198 y cierra cualquier servidor local de la aplicación antes de abrirla.

## Windows · 0.18.0

La primera vez se abre **Cuentas**. Si ya hay una cuenta de entrada guardada, se abre **Bandeja**. Puedes cambiar el idioma y el tema en la barra superior. El correo funciona sin configurar IA.

### IMAP, POP3 y SMTP

En **Ajustes → Cuentas** pulsa **Añadir cuenta** y elige **IMAP** o **POP3**. Si todavía no hay cuentas, el formulario ya estará abierto. El botón + de Bandeja también abre el formulario vacío.

1. Escribe la dirección una vez. En **Correo de entrada** escribe el servidor sin https://, el puerto y la contraseña de aplicación. Si el usuario coincide con tu correo, deja **Usuario** vacío.
2. Para recibir únicamente, autoriza la entrada y pulsa **Guardar recepción**. Para enviar también, marca **Configurar envío (opcional)** y completa **Correo de salida · SMTP**. Puedes indicar otro usuario y contraseña o elegir **Usar usuario y contraseña de entrada** si tu proveedor usa los mismos datos. Revisa y autoriza cada destino.
3. **Guardar la cuenta en este equipo hasta que la desconecte** aparece marcado cuando Windows ofrece almacenamiento seguro. Si lo desmarcas, la conexión se cerrará al salir. Las credenciales guardadas se cifran con una clave protegida por Windows. Al abrir la aplicación se actualizan las bandejas guardadas.
4. Pulsa **Guardar recepción y envío**. No se envía ningún correo. Si la salida falla, la entrada queda conectada. Corrige la salida, vuelve a autorizar el destino y pulsa **Guardar y habilitar SMTP**. Comprueba que la cuenta muestre **IMAP + SMTP** o **POP3 + SMTP**.

También puedes activarlo más tarde. En **Cuentas**, selecciona la cuenta IMAP o POP3 y pulsa **Configurar envío (SMTP)**. Si ya está conectado, **Administrar envío (SMTP)** abre la conexión de salida. Al desconectar únicamente SMTP conservas la cuenta de entrada.

Elige **Color** junto a cada cuenta para identificarla en la bandeja unificada. La muestra y el borde cambian al seleccionar un color. Para cambiarlo después, abre la bandeja unificada y selecciona una dirección. El color se guarda en este dispositivo.

IMAP usa TLS en 993 y POP3 en 995. SMTP usa TLS en 465 y exige STARTTLS en 587. Los puertos personalizados entre 1024 y 65535 requieren TLS desde el inicio. Se necesita un nombre público con IPv4 y certificado válido. Si el proveedor exige OAuth, usa la opción correspondiente cuando esté habilitada.

En instalaciones administradas, la lista ICLARE_MAIL_HOSTS tiene prioridad. El servidor local iniciado por separado requiere esa lista. La demo web solo usa ejemplos ficticios.

### Administrar una cuenta

En **Cuentas**, selecciona tu dirección. **Actualizar contraseña** conserva el servidor y el usuario. Si cambió la contraseña en ambos protocolos, actualiza también la salida desde **Administrar envío (SMTP)**. Para retirar completamente una cuenta quita la salida y la entrada. El correo del proveedor se conserva.

Si ves una fecha de caducidad de una instalación anterior, pulsa **Guardar esta conexión hasta que la desconecte** en cada conexión que quieras conservar. Así autorizas el cambio sin escribir la contraseña de nuevo. Si la sesión anterior ya terminó, vuelve a conectar la cuenta. Los permisos OAuth dependen del proveedor. La duración del permiso del agente y la revisión de cada envío son independientes del guardado.

### Leer y responder

Redactar, responder y reenviar abren ventanas independientes. Puedes consultar la bandeja y preparar varios correos, incluso de una sola cuenta. Cada ventana tiene su propia revisión. Los borradores están en memoria y se pierden al cerrar o recargar la ventana.

Al abrir un mensaje, **Responder** y **Reenviar** permanecen arriba mientras lees. Si hay más destinatarios visibles que caben en el límite de envío, **Responder a todos** añade los otros destinatarios en Cc. Comprueba las direcciones en **Destinatarios** y en la revisión final, sobre todo si la dirección de respuesta difiere del remitente. En las cuentas de solo recepción puedes configurar SMTP desde **Cuentas**.

La vista con formato conserva títulos, tablas, colores y parte del diseño. Puedes alternar con **Texto plano**. Las imágenes remotas permanecen bloqueadas. Pulsa un enlace HTTPS para ver su destino y copiarlo.

### Firma y formato

1. En **Cuentas**, elige la dirección con envío habilitado, despliega **Firma de correo**, escribe tu nombre en la primera línea y añade los demás datos debajo. Pulsa **Guardar firma**. Para eliminarla borra el texto y pulsa **Eliminar firma**.
2. Al redactar, selecciona el remitente. Se inserta su firma con la primera línea en negrita. **Quitar firma** la omite solo en ese correo. Si la conexión SMTP es temporal, su firma también lo es.
3. Selecciona texto y elige fuente, tamaño, color, negrita, cursiva o subrayado. También funcionan Ctrl+B, Ctrl+I, Ctrl+U y Ctrl+Z. El texto pegado pierde los estilos externos.
4. Pulsa **Revisar** y comprueba todos los destinatarios, la firma y el formato. **Editar** te permite corregir el mensaje antes de confirmar. El envío incluye texto compatible para clientes sin formato.

### IA

1. Abre **Ajustes → IA → Modelo de IA**. Selecciona el proveedor una sola vez. Para trabajar sin proveedor elige **Sin IA**. Esa opción aplica reglas de texto y no usa un modelo.
2. Si el proveedor es externo, introduce su clave API personal en el campo de contraseña. Usa una clave restringida y controla el gasto en el proveedor. Indica el identificador de un modelo al que tengas acceso y pulsa **Guardar cambios**. Para **Ollama local** basta el nombre del modelo instalado.
3. **Clave guardada** indica que se conservó la clave. Antes o después de guardar, comprueba la clave y el modelo con **Verificar modelo → Verificar conexión**. Se pide una respuesta corta sin incluir tus mensajes. Verificar no guarda la clave ni cambia el modelo activo. El proveedor puede cobrar por esa solicitud. Para escribir o resumir tendrás que autorizar el contenido por separado.
4. **Guardar solo conexión** permite añadir una segunda clave sin cambiar el proveedor de escritura. Con una clave de OpenAI o Nebius recién introducida o guardada puedes pulsar **Consultar modelos de mi cuenta**. El catálogo puede incluir modelos incompatibles con redacción. Verifica el modelo elegido. **Por función** asigna motores a la lectura y al asistente de reglas. Los cambios no autorizan el envío de datos.
5. En **Dictado** elige **Whisper en este equipo** para Windows x64. Se incluye en el instalador. No requiere una cuenta de IA. Pulsa el micrófono, concede acceso si Windows lo solicita y habla. La onda refleja tu voz. La transcripción provisional se actualiza mientras hablas según la velocidad de tu equipo. Cada frase se inserta una vez en las pausas, cada diez segundos de habla continua o al detener. Se usa el idioma de la aplicación. Puedes dictar en el correo, en las instrucciones o al proponer una regla. Cada captura dura hasta dos minutos. Cerrar, cancelar u ocultar interrumpe la grabación sin retirar texto ya insertado.
6. Si eliges OpenAI en Dictado, el botón lleva el nombre de OpenAI y el símbolo de coste. Al detener la grabación o alcanzar dos minutos se envía el clip a ese proveedor. Cancela con la X para descartarlo antes del envío.
7. En una respuesta, escribe o dicta tus indicaciones en **Escribir con IA**. Puedes excluir el mensaje recibido. Revisa el contenido antes de autorizar la consulta. Solo se incluye el asunto y texto de ese mensaje, hasta 4000 caracteres, junto con las instrucciones y el estilo. Para corregir solo una frase, selecciónala antes de abrir el asistente. El resultado es editable y el envío de correo se revisa por separado.

Al guardar, Windows protege las claves en tu perfil hasta que las quites. No hay un plazo de siete días. Una clave que solo existía en memoria en una versión anterior debe introducirse una vez. Si el almacenamiento protegido falla, la aplicación te avisa. No guardes una clave en un equipo compartido. El proveedor puede caducarla o revocarla.

Para sustituir una clave, selecciona el proveedor, escribe la nueva y guarda. Para eliminarla pulsa **Quitar → Confirmar eliminación**. La eliminación desactiva las funciones que dependían de esa clave. Para invalidarla también en el proveedor, revócala allí.

## Entorno de ejemplos para desarrollo

El comando separado `npm run local:examples` abre el entorno web de desarrollo con cuentas ficticias.

En **Integraciones → Conexiones de correo**, el sitio muestra ejemplos ficticios. Para leer encabezados reales necesitas la edición local. El sitio no recoge contraseñas de correo ni se conecta a tu equipo.

## Ejecutar desde el código fuente (solo desarrollo)

Usa un equipo de confianza con Node 24, npm y la utilidad zip. Extrae el código fuente, abre una terminal en la carpeta que contiene package.json y ejecuta lo siguiente.

```sh
npm ci
npm run local
```

Abre http://127.0.0.1:4198 en el mismo equipo. El servidor es de un solo usuario. No lo expongas en red ni compartas el puerto. Para aplicar cambios de configuración, detén el servidor y vuelve a ejecutar el comando con las variables correspondientes. Las claves de IA locales caducan al detener el servidor. La conservación de las sesiones de correo es opcional.

### Ollama en tu equipo

1. [Instala Ollama](https://ollama.com/download), inicia el servidor local y elige un modelo que quepa en tu equipo. Para mantener el procesamiento en el dispositivo, inicia Ollama con `OLLAMA_NO_CLOUD=1`. Revisa la licencia del modelo antes de descargarlo.
2. Abre **Ajustes → IA → Modelo de IA → Ollama local**. Si Ollama ya está abierto, pulsa **Actualizar modelos**. iClare consulta los modelos del equipo sin transmitir textos y sin descargar modelos.
3. Elige un modelo local o escribe su identificador, pulsa **Verificar modelo → Verificar conexión** y después **Guardar cambios**. El servidor local debe responder en 127.0.0.1, puerto 11434. La verificación utiliza una solicitud breve sin correo. Ollama local funciona sin clave API ni cuota diaria de iClare.

### Gmail y Microsoft 365 en el servidor de ejemplos

Necesitas una aplicación OAuth registrada por el propietario. Autoriza como dirección de retorno de escritorio `http://127.0.0.1:4198/api/mail/callback`. Google requiere el cliente de escritorio, la API de Gmail activada y usuarios de prueba habilitados. Microsoft requiere un cliente público de escritorio compatible con el tipo de cuenta y el retorno de bucle local. El administrador puede tener que autorizar los permisos.

| Servicio | Variables del proceso local | Permisos |
| --- | --- | --- |
| Google | ICLARE_GOOGLE_ID e ICLARE_GOOGLE_SECRET | gmail.metadata |
| Microsoft | ICLARE_MICROSOFT_ID | User.Read y Mail.ReadBasic |

Carga los valores mediante un gestor de secretos local. No los incluyas en el repositorio ni en variables VITE. Inicia el servidor y elige **Continuar con** en Integraciones. Tras autorizar, vuelve a la ventana de iClare y elige la cuenta. Pulsa **Sincronizar encabezados**. El acceso caduca en una hora como máximo y no hay renovación silenciosa.

## Qué se conserva

- Puedes conectar varias cuentas. IMAP muestra hasta 100 encabezados por página. Selecciona una cuenta y pulsa **Mensajes anteriores** al pie de la lista. **Volver a los más recientes** regresa al inicio. La búsqueda se aplica a la página actual. Los cuerpos se leen a petición y no se guardan en la caché.
- Por defecto la caché dura la sesión. Para conservarla tras reiniciar, configura juntas ICLARE_CACHE_PATH con una ruta privada fuera del proyecto e ICLARE_CACHE_KEY con 32 bytes aleatorios en base64 mantenidos en un gestor de secretos. Se cifra cada ventana con AES-GCM. Los registros vencen a las 24 horas y se purgan al abrir o consultar la caché. Conserva la clave o elimina de forma segura la caché antes de reemplazarla.
- Desconectar borra la sesión y el registro de caché activo. Revoca también el permiso o la contraseña de aplicación en el proveedor. Las credenciales guardadas no tienen vencimiento impuesto por la aplicación. Para olvidar los datos de entrada y salida, desconecta ambos protocolos.
- La ventana de recepción muestra los mensajes recientes y no sirve como copia de seguridad. Si hay un error de cuota, espera antes de reintentar. No se hacen reintentos automáticos.

## Correo unificado

1. Abre **Cuentas**. Introduce una dirección y pulsa **Detectar proveedor**. El asistente reconoce dominios comunes de Google y Microsoft. Para otros dominios sugiere IMAP. Comprueba siempre el servidor autorizado antes de introducir la contraseña.
2. En el modo de lectura por API del servidor de ejemplos, activa el permiso de lectura bajo demanda solo si quieres abrir mensajes. Google usará gmail.readonly y Microsoft Mail.Read junto con User.Read. Sin ese permiso se mantienen los metadatos. Tras autorizar, selecciona la cuenta y sincroniza.
3. Pulsa **Abrir bandeja unificada**. En Windows, IMAP consulta los encabezados cada dos minutos mientras la bandeja está visible. Selecciona la cuenta para cambiar su color o desactivar la consulta periódica. La flecha de actualización respeta el filtro de cuenta. Las automatizaciones que autorices tienen su propia programación mientras la aplicación esté abierta.
4. Abre un mensaje para leer texto y formato básico. Se bloquean recursos externos, navegación automática, estilos no admitidos y scripts. Se admiten cuerpos de hasta 8 MiB. Si falla la parte HTML de un mensaje IMAP, se intenta mostrar su alternativa de texto plano. Pulsa cada adjunto para descargarlo, hasta 8 MiB. Puede contener material peligroso. Comprueba su origen antes de abrirlo. Gmail puede incluir partes pequeñas en la respuesta al abrir el mensaje. POP3 requiere descargar de nuevo el mensaje entero en cada operación y solicita confirmación. Se rechazan mensajes POP3 mayores de 8 MiB.
5. Para enviar, activa SMTP al crear la cuenta o desde Cuentas. Usa **Redactar**, **Responder**, **Responder a todos** o **Reenviar**. Revisa la cuenta, Para, Cc, Cco, asunto y texto. El reenvío copia solo texto. Los mensajes no incorporan adjuntos ni notas privadas. **Confirmar y enviar** es una acción real en local, irreversible. Una revisión caduca al cabo de dos minutos. Si el resultado es incierto o parcial, comprueba la entrega con el proveedor antes de repetir. No se crea una copia en Enviados.

En el sitio privado, **Correo unificado** contiene dos cuentas ficticias. La confirmación simula el envío y no llama a ningún servicio de correo.

## Otros sistemas

### Linux y macOS

El .pkg para Mac con Apple Silicon incluye Node.js y guarda la clave de tus cuentas en el Llavero. Requiere macOS 13.5 o posterior.

En Ubuntu 24.04 x64 instala Node.js 24 y WebKitGTK 4.1 antes de abrir el .deb. La clave de tus cuentas se guarda en el llavero del sistema, como GNOME Keyring. Si no hay ninguno, la aplicación avisa y las cuentas duran hasta cerrarla. Mantén activas las protecciones del sistema.

## Agente de correo · versión 9 · solo en la demo web

Desde 0.25.0 la aplicación de escritorio usa **Clara** y esta ventana no aparece en ella.

En **Bandeja → Agente de correo**, confirma la cuenta y elige **Solo lectura** o **Copiloto**. Pulsa **Permitir acceso**. El permiso se limita a encabezados recientes y caduca en 15 minutos o al finalizar la sesión si termina antes. **Revocar** detiene la regla y cancela la revisión. Cerrar el cuadro deja el permiso vigente hasta su vencimiento.

- Prueba «Mostrar de Maya», «Mostrar hoy» o «Mostrar asunto Atlas». Para consultar no leídos, el proveedor debe comunicar el estado de lectura.
- Con Copiloto prueba «Dar seguimiento a los no leídos». Revisa la lista y selecciona los correos antes de aprobar. **Seguimientos** permite deshacer el lote y descargar un recordatorio de calendario sin contenido de correo para mañana a las 9. El calendario externo no se modifica al deshacer.
- «Vigila asunto Atlas» propone una regla para crear hasta cinco seguimientos locales al sincronizar mensajes nuevos. Actívala por separado. Pulsa **Sincronizar correo** o habilita la sincronización periódica por cuenta. En la demo, actualizar añade un mensaje ficticio de Atlas en la primera cuenta. Puedes pausar, reanudar o detener la regla. Al reanudar se omiten los mensajes vistos durante la pausa.
- Si has configurado un modelo en Configuración de IA, **Interpretar con IA** muestra la orden que recibirá ese proveedor. Solo rellena el editor. Debes revisar la orden y pulsar **Vista previa**. Los comandos básicos funcionan sin clave.
- En un mensaje abierto puedes resumir o sugerir una respuesta y, al redactar, dictar o mejorar el texto. Elige el motor y revisa cada transferencia. El permiso de encabezados nunca autoriza una llamada al modelo. No uses información confidencial con proveedores sin autorización.

Los seguimientos no cambian el buzón del proveedor. La demo los conserva mientras permanezcas en Correo unificado. En la edición local se guardan hasta 100 tareas y 100 eventos por cuenta. Con caché cifrada el registro caduca 24 horas después de la última escritura. Desconectar elimina ese registro. Las reglas y autorizaciones no se guardan al reiniciar.
