# Conexiones de correo e IA en iClare Mail

## Desde la demo privada

En **Configuración de IA**, elige Nebius u Ollama Cloud. Pulsa **Obtener clave** para crear una clave personal en el proveedor. Usa una clave restringida con límite de gasto. Pégala solo en el campo de contraseña de iClare. Elige el modelo de tu cuenta, selecciona el proveedor en **Redacción** y guarda. **Probar modelo** requiere tu autorización y puede tener coste. Si el modelo sugerido no está disponible, copia el identificador exacto de tu catálogo. El dictado en la nube sigue utilizando la clave de OpenAI.

En **Integraciones → Conexiones de correo**, el sitio muestra ejemplos ficticios. Para leer encabezados reales necesitas la edición local. El sitio no recoge contraseñas de correo ni se conecta a tu equipo.

## Desde tu equipo

Usa un equipo de confianza con Node 24, npm y la utilidad zip. Extrae el código fuente, abre una terminal en la carpeta que contiene package.json y ejecuta lo siguiente.

```sh
npm ci
npm run local
```

Abre http://127.0.0.1:4198 en el mismo equipo. El servidor es de un solo usuario. No lo expongas en red ni compartas el puerto. Para aplicar cambios de configuración, detén el servidor y vuelve a ejecutar el comando con las variables correspondientes. Las claves de IA locales caducan al detener el servidor. La conservación de las sesiones de correo es opcional.

### Ollama en tu equipo

1. [Instala Ollama](https://ollama.com/download), inicia el servidor local y elige un modelo que quepa en tu equipo. Para mantener el procesamiento en el dispositivo, inicia Ollama con `OLLAMA_NO_CLOUD=1`. Revisa la licencia del modelo antes de descargarlo.
2. Usa `ollama list` para ver los modelos instalados. Puedes instalar uno por separado con `ollama pull` seguido del identificador que elijas. iClare no descarga modelos automáticamente.
3. En **Configuración de IA → Ollama local**, escribe el nombre exacto del modelo instalado, elige **Ollama local** en **Redacción** y guarda. Pulsa **Probar modelo**. El servidor local de iClare consulta el modelo en 127.0.0.1, puerto 11434. No necesita clave API.

### IMAP, POP3 y SMTP

En la aplicación de escritorio elige **Conectar mi correo** y selecciona **IMAP** o **POP3**. También puedes entrar desde **Integraciones → Conexiones de correo**.

1. Escribe la dirección una vez. En **Correo de entrada** escribe el servidor sin https://, el puerto y la contraseña de aplicación. Si el usuario coincide con tu correo, deja **Usuario** vacío.
2. Para recibir únicamente, autoriza la entrada y pulsa **Guardar recepción**. Para enviar también, marca **Configurar envío (opcional)** y completa **Correo de salida · SMTP**. Puedes indicar otro usuario y contraseña o elegir **Usar usuario y contraseña de entrada** si tu proveedor usa los mismos datos. Revisa y autoriza cada destino.
3. En Windows puedes marcar **Recordar credenciales cifradas en este equipo durante 7 días** antes de guardar. Sin esa opción la sesión dura hasta 15 minutos o hasta cerrar la aplicación. Al volver a abrirla, sincroniza la bandeja para leer los encabezados.
4. Pulsa **Guardar recepción y envío**. No se envía ningún correo. Si la salida falla, la entrada queda conectada. Corrige la salida, vuelve a autorizar el destino y pulsa **Guardar y habilitar SMTP**. En **Tus cuentas** comprueba que la misma dirección muestre **Recepción y envío (SMTP)**.

También puedes activarlo más tarde. En **Integraciones → Conexiones de correo**, selecciona la cuenta IMAP o POP3 y pulsa **Configurar envío (SMTP)**. Si ya está conectado, **Administrar envío (SMTP)** abre la conexión de salida. Al desconectar únicamente SMTP conservas la cuenta de entrada.

Elige **Color** junto a cada cuenta para identificarla en la bandeja unificada. La muestra y el borde cambian al seleccionar un color. Para cambiarlo después, abre la bandeja unificada y selecciona una dirección. El color se guarda en este dispositivo.

IMAP usa TLS en 993 y POP3 en 995. SMTP usa TLS en 465 y exige STARTTLS en 587. Los puertos personalizados entre 1024 y 65535 requieren TLS desde el inicio. Se necesita un nombre público con IPv4 y certificado válido. Si el proveedor exige OAuth, usa la opción correspondiente cuando esté habilitada.

En instalaciones administradas, la lista ICLARE_MAIL_HOSTS tiene prioridad. El servidor local iniciado por separado requiere esa lista. La demo web solo usa ejemplos ficticios.

### Gmail y Microsoft 365

Necesitas una aplicación OAuth registrada por el propietario. Autoriza como dirección de retorno de escritorio `http://127.0.0.1:4198/api/mail/callback`. Google requiere el cliente de escritorio, la API de Gmail activada y usuarios de prueba habilitados. Microsoft requiere un cliente público de escritorio compatible con el tipo de cuenta y el retorno de bucle local. El administrador puede tener que autorizar los permisos.

| Servicio | Variables del proceso local | Permisos |
| --- | --- | --- |
| Google | ICLARE_GOOGLE_ID e ICLARE_GOOGLE_SECRET | gmail.metadata |
| Microsoft | ICLARE_MICROSOFT_ID | User.Read y Mail.ReadBasic |

Carga los valores mediante un gestor de secretos local. No los incluyas en el repositorio ni en variables VITE. Inicia el servidor y elige **Continuar con** en Integraciones. Tras autorizar, vuelve a la ventana de iClare y elige la cuenta. Pulsa **Sincronizar encabezados**. El acceso caduca en una hora como máximo y no hay renovación silenciosa.

## Qué se conserva

- La lista de conexiones admite varias cuentas. Cada cuenta muestra hasta 20 encabezados recientes separados de la bandeja ficticia y de los asistentes. El contenido se obtiene bajo demanda y no se guarda en la caché. Los cambios en el proveedor pueden modificar qué mensajes aparecen.
- Por defecto la caché dura la sesión. Para conservarla tras reiniciar, configura juntas ICLARE_CACHE_PATH con una ruta privada fuera del proyecto e ICLARE_CACHE_KEY con 32 bytes aleatorios en base64 mantenidos en un gestor de secretos. Se cifra cada ventana con AES-GCM. Los registros vencen a las 24 horas y se purgan al abrir o consultar la caché. Conserva la clave o elimina de forma segura la caché antes de reemplazarla.
- Desconectar borra la sesión y el registro de caché activo. Revoca también el permiso o la contraseña de aplicación en el proveedor. Las sesiones de IMAP, POP3 y SMTP duran 15 minutos por defecto. Con la caché cifrada habilitada, la casilla de recordar permite conservar una contraseña de aplicación cifrada hasta 7 días. Para olvidar los datos de entrada y salida, desconecta ambos protocolos.
- Este piloto no sustituye una copia de seguridad ni una bandeja completa. Usa cuentas de prueba autorizadas. Si hay un error de cuota, espera antes de reintentar. No se hacen reintentos automáticos.

## Correo unificado

1. Abre **Correo unificado → Configurar cuentas**. Introduce una dirección y pulsa **Detectar proveedor**. El asistente reconoce dominios comunes de Google y Microsoft. Para otros dominios sugiere IMAP. Comprueba siempre el servidor autorizado antes de introducir la contraseña.
2. En OAuth, activa el permiso de lectura bajo demanda solo si quieres abrir mensajes. Google usará gmail.readonly y Microsoft Mail.Read junto con User.Read. Sin ese permiso se mantienen los metadatos. Tras autorizar, selecciona la cuenta y sincroniza.
3. Pulsa **Abrir bandeja unificada**. Elige una cuenta para cambiar su color y activar la consulta de encabezados cada dos minutos mientras la vista permanezca abierta y visible. Al salir se desactiva. La flecha de actualización respeta el filtro de cuenta.
4. Abre un mensaje para leer texto y formato básico. Se bloquean las imágenes, enlaces activos, estilos y scripts. El límite de texto es 1 MiB. Pulsa cada adjunto para descargarlo, hasta 8 MiB. Puede contener material peligroso. Comprueba su origen antes de abrirlo. Gmail puede incluir partes pequeñas en la respuesta al abrir el mensaje. POP3 requiere descargar de nuevo el mensaje entero en cada operación y solicita confirmación. Se rechazan mensajes POP3 mayores de 8 MiB.
5. Para enviar, activa SMTP al crear la cuenta o desde Integraciones. Usa **Redactar**, **Responder** o **Reenviar**. Revisa la cuenta, Para, Cc, Cco, asunto y texto. El reenvío copia solo texto. Los mensajes no incorporan adjuntos ni notas privadas. **Confirmar y enviar** es una acción real en local, irreversible. Una revisión caduca al cabo de dos minutos. Si el resultado es incierto o parcial, comprueba la entrega con el proveedor antes de repetir. No se crea una copia en Enviados.

En el sitio privado, **Correo unificado** contiene dos cuentas ficticias. La confirmación simula el envío y no llama a ningún servicio de correo.

## Escritorio experimental

### Windows 10 y 11 de 64 bits (x64)

1. En GitHub Actions abre **Desktop** y elige la compilación aprobada para la prueba. Descarga **iClare-Mail-Windows-x64**.
2. En **Descargas**, haz clic derecho en el ZIP y elige **Extraer todo**.
3. Abre **iClare-Mail-Setup.exe** con doble clic, elige **Español** y sigue el asistente. El instalador incluye su propia copia de Node. Puede requerir Internet para descargar WebView2 de Microsoft si falta en el equipo.
4. Abre **iClare Mail** desde Inicio y elige **Explorar demo**. Para quitar la aplicación, ve a **Configuración → Aplicaciones → Aplicaciones instaladas**.

Esta compilación interna aún carece de firma digital del editor. Si Windows la bloquea, detén la prueba y conserva el mensaje de seguridad. Mantén libre el puerto 4198 y cierra cualquier servidor local de la aplicación antes de abrirla.

### Linux y macOS

Extrae el ZIP y luego iclare-mail.tar.gz. Conserva desktop-out completo. Estas ediciones portátiles requieren Node 24 en PATH y el motor web del sistema (WebKitGTK 4.1 en Linux). Abre iclare-mail desde un terminal con las variables indicadas arriba.

## Agente de correo · versión 9

En **Correo unificado → Agente de correo**, confirma la cuenta y elige **Solo lectura** o **Copiloto**. Pulsa **Permitir acceso**. El permiso se limita a encabezados recientes y caduca en 15 minutos o al finalizar la sesión si termina antes. **Revocar** detiene la regla y cancela la revisión. Cerrar el cuadro deja el permiso vigente hasta su vencimiento.

- Prueba «Mostrar de Maya», «Mostrar hoy» o «Mostrar asunto Atlas». Para consultar no leídos, el proveedor debe comunicar el estado de lectura.
- Con Copiloto prueba «Dar seguimiento a los no leídos». Revisa la lista y selecciona los correos antes de aprobar. **Seguimientos** permite deshacer el lote y descargar un recordatorio de calendario sin contenido de correo para mañana a las 9. El calendario externo no se modifica al deshacer.
- «Vigila asunto Atlas» propone una regla para crear hasta cinco seguimientos locales al sincronizar mensajes nuevos. Actívala por separado. Pulsa **Sincronizar correo** o habilita la sincronización periódica por cuenta. En la demo, actualizar añade un mensaje ficticio de Atlas en la primera cuenta. Puedes pausar, reanudar o detener la regla. Al reanudar se omiten los mensajes vistos durante la pausa.
- Si has configurado un modelo en Configuración de IA, **Interpretar con IA** muestra la orden que recibirá ese proveedor. Solo rellena el editor. Debes revisar la orden y pulsar **Vista previa**. Los comandos básicos funcionan sin clave.
- En un mensaje abierto puedes resumir o sugerir una respuesta y, al redactar, dictar o mejorar el texto. Elige el motor y revisa cada transferencia. El permiso de encabezados nunca autoriza una llamada al modelo. No uses información confidencial con proveedores sin autorización.

Los seguimientos no cambian el buzón del proveedor. La demo los conserva mientras permanezcas en Correo unificado. En la edición local se guardan hasta 100 tareas y 100 eventos por cuenta. Con caché cifrada el registro caduca 24 horas después de la última escritura. Desconectar elimina ese registro. Las reglas y autorizaciones no se guardan al reiniciar.

## Primera apertura · 0.10.0

Pulsa **Empezar**. En el paso 3 elige **Usar cuentas de prueba** para probar todos los pasos sin credenciales o **Conectar mi correo** para vincular un buzón existente. En escritorio puedes configurar los servidores en ese mismo paso. La conexión inicial a IMAP o POP3 lee encabezados tras pulsar el botón de conexión. En OAuth puedes elegir la cuenta autorizada y sincronizar los encabezados. Una verificación SMTP por sí sola no crea una bandeja.

El asistente recuerda el paso actual al cerrar. **Explorar demo** y **Omitir configuración** abren el centro de comandos. Puedes repetir el recorrido desde **Ajustes → Asistente de bienvenida**. Se conservan los cambios ya aplicados. El color y logo de la demo se asocian a la vista activa. Las cuentas conectadas tienen colores independientes. Ocultar asuntos solo afecta a las listas. En el paso de IA pulsa **Guardar cambios** antes de continuar si modificaste el modelo o el dictado.
