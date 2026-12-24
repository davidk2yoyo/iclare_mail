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

Abre http://127.0.0.1:4198 en el mismo equipo. El servidor es de un solo usuario. No lo expongas en red ni compartas el puerto. Para aplicar cambios de configuración, detén el servidor y vuelve a ejecutar el comando con las variables correspondientes. Las claves y sesiones locales caducan al detener el servidor.

### Ollama en tu equipo

1. [Instala Ollama](https://ollama.com/download), inicia el servidor local y elige un modelo que quepa en tu equipo. Para mantener el procesamiento en el dispositivo, inicia Ollama con `OLLAMA_NO_CLOUD=1`. Revisa la licencia del modelo antes de descargarlo.
2. Usa `ollama list` para ver los modelos instalados. Puedes instalar uno por separado con `ollama pull` seguido del identificador que elijas. iClare no descarga modelos automáticamente.
3. En **Configuración de IA → Ollama local**, escribe el nombre exacto del modelo instalado, elige **Ollama local** en **Redacción** y guarda. Pulsa **Probar modelo**. El servidor local de iClare consulta el modelo en 127.0.0.1, puerto 11434. No necesita clave API.

### IMAP, POP3 y SMTP

Autoriza solo nombres de servidor que hayas verificado con tu proveedor. Define la variable antes de arrancar la aplicación. Sustituye estos dominios ficticios por los de tu cuenta de pruebas.

```sh
ICLARE_MAIL_HOSTS=imap.example.test,pop.example.test,smtp.example.test npm run local
```

En PowerShell usa `$env:ICLARE_MAIL_HOSTS = "imap.example.test,pop.example.test,smtp.example.test"` y después `npm run local`.

En **Integraciones**, elige el protocolo y servidor, introduce la dirección y una contraseña de aplicación revocable si el proveedor la permite. Evita la contraseña normal del buzón. Solo se admite TLS implícito con certificado válido. Usa IMAP en 993 o POP3 en 995 con UIDL y TOP. SMTP en 465 solo verifica la conexión y autenticación. No hay envío. Si el proveedor exige OAuth, utiliza la opción correspondiente.

### Gmail y Microsoft 365

Necesitas una aplicación OAuth registrada por el propietario. Autoriza como dirección de retorno de escritorio `http://127.0.0.1:4198/api/mail/callback`. Google requiere el cliente de escritorio, la API de Gmail activada y usuarios de prueba habilitados. Microsoft requiere un cliente público de escritorio compatible con el tipo de cuenta y el retorno de bucle local. El administrador puede tener que autorizar los permisos.

| Servicio | Variables del proceso local | Permisos |
| --- | --- | --- |
| Google | ICLARE_GOOGLE_ID e ICLARE_GOOGLE_SECRET | gmail.metadata |
| Microsoft | ICLARE_MICROSOFT_ID | User.Read y Mail.ReadBasic |

Carga los valores mediante un gestor de secretos local. No los incluyas en el repositorio ni en variables VITE. Inicia el servidor y elige **Continuar con** en Integraciones. Tras autorizar, vuelve a la ventana de iClare y elige la cuenta. Pulsa **Sincronizar encabezados**. El acceso caduca en una hora como máximo y no hay renovación silenciosa.

## Qué se conserva

- La lista de conexiones admite varias cuentas. Cada sincronización es manual y muestra hasta 20 encabezados recientes, separados de la bandeja ficticia y de los asistentes. No se importan cuerpos ni adjuntos. Los cambios en el proveedor pueden modificar qué mensajes aparecen.
- Por defecto la caché dura la sesión. Para conservarla tras reiniciar, configura juntas ICLARE_CACHE_PATH con una ruta privada fuera del proyecto e ICLARE_CACHE_KEY con 32 bytes aleatorios en base64 mantenidos en un gestor de secretos. Se cifra cada ventana con AES-GCM. Los registros vencen a las 24 horas y se purgan al abrir o consultar la caché. Conserva la clave o elimina de forma segura la caché antes de reemplazarla.
- Desconectar borra la sesión y el registro de caché activo. Revoca también el permiso o la contraseña de aplicación en el proveedor. Las credenciales de IMAP y POP3 solo están en memoria durante la sesión de 15 minutos. La verificación SMTP no conserva la contraseña.
- Este piloto no sustituye una copia de seguridad ni una bandeja completa. Usa cuentas de prueba autorizadas. Si hay un error de cuota, espera antes de reintentar. No se hacen reintentos automáticos.
