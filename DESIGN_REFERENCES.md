# Design references


## 0.43 · Navegación sin conexión

Se conserva el patrón de cuenta visible de la versión 0.42. Durante una actualización, la lista guardada y el selector se mantienen en pantalla. El indicador de sincronización permanece en la barra y la línea de correo guardado muestra el estado sin conexión. Las capturas de prueba usan cuentas ficticias.

## 0.42 · Firmas y cuentas

[Plain](https://mobbin.com/screens/e69602bb-3325-4126-add6-392a3cb35636?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) muestra la firma y la acción de guardar en el mismo bloque. [GoDaddy](https://mobbin.com/screens/ad844b1b-8ba7-4310-91f9-192b8a8514e3?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) muestra cómo separar el contenido editable de una muestra. En iClare Mail, la vista previa se genera a partir del editor y conserva el contexto de la dirección remitente, siguiendo el patrón de cuenta de [Attio](https://mobbin.com/screens/2506b870-d047-46f9-b6b8-f3e88e4f1e54?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp).

## 0.36.1 · Lector y cuentas

En [Superhuman Mail](https://mobbin.com/screens/924681d4-6798-4199-8f93-7abe8f17b0bc?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) observamos cómo mantener las respuestas junto al mensaje y distinguir a cada participante. En iClare el historial se despliega bajo el asunto y Clara propone un borrador editable. [Mailchimp](https://mobbin.com/screens/28e8de1d-d7cc-4059-b4ce-bfc226084bdd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) sirvió de referencia para separar bloques del mensaje. De [Bonsai](https://mobbin.com/screens/e7a8c6c9-efdd-474c-a749-c0fd9695acfb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) tomamos la separación entre identidad de la conexión, estado y acciones. Las imágenes de validación usan datos de prueba propios.

## Lectura de mensajes adjuntos

En [Front](https://mobbin.com/screens/e76813b4-e441-4d4b-baa4-5b10369db353?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) vimos el nombre y el tamaño del adjunto junto a una acción de descarga separada. La tarjeta de correo de iClare muestra «Ver correo» y reserva la flecha para descargar. El lector protegido se cierra con Escape para regresar al mensaje que lo contiene.

## 0.35 · Actualizaciones

En Mobbin revisamos [Cal.com](https://mobbin.com/screens/2784accd-f985-4750-ae43-d0950ac9b362?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) para agrupar opciones en una columna de lectura y [incident.io](https://mobbin.com/screens/6a3bbfdf-6105-4efc-a20e-2d06fb0428fd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) para asociar el interruptor a su explicación. La versión y su acción aparecen primero. El historial se expande bajo el canal y el diagnóstico se revisa antes de copiarlo.

## 0.34 · Correo de escritorio y Clara

Patrones observados en Mobbin y adaptados a iClare Mail. Las capturas de terceros quedan fuera del producto.

- [Superhuman Mail](https://mobbin.com/screens/28015fb0-2df9-4c7f-a6de-534bb84067c6?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) y [Front](https://mobbin.com/screens/9743256b-dd7b-46a2-9a8a-a11598e3cc75?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) agrupan las herramientas de envío. Adjuntos y programación tienen una franja propia al pie para que se distinga lo que recibe el destinatario.
- [Notion Mail](https://mobbin.com/screens/420e47f2-c1d2-43dc-94b4-0aa793d2ea62?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) y [Front](https://mobbin.com/screens/b701a2e5-bd01-4443-b9fb-33e4886e28ff?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) mantienen los criterios cerca de la lista. En iClare las fechas se filtran desde la búsqueda. La paleta identifica las preferencias visuales. Las carpetas se eligen por ruta y las etiquetas locales tienen sugerencias.
- [ChatGPT](https://mobbin.com/screens/aa10c227-727c-4f1c-b628-c219f29cbfb8?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) y [Remote](https://mobbin.com/screens/0bcf6705-7614-4e61-a3ca-40acb5cd7e3a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) facilitan reabrir temas anteriores. Las pestañas de Clara muestran los últimos temas del buzón activo y el historial permite recuperar o eliminar los demás.
- [Pipedrive](https://mobbin.com/screens/b5baec3a-d198-46fd-8b21-1d0b123334dd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) inspira la revisión de sugerencias. La firma propuesta puede descartarse o editarse antes de guardarla.

El color del buzón aparece en la selección y el ambiente del centro de comandos. Las áreas de escritura y lectura conservan el contraste del tema. El marco integrado se limita a Windows.

## 0.32 · Centro de comandos

Las capturas de referencia aportadas por el propietario guían la composición en ambos temas. Se recuperan la identidad orbital, las ondas, el cuadro de instrucciones, las tarjetas de prioridad y agentes y el selector superior. El patrón de reglas progresivas ya estudiado se aplica a los campos de horario y condiciones. La cuenta unificada exige una elección explícita. En pantallas pequeñas se abre la navegación desde Carpetas. Todos los iconos de marca proceden de los recursos locales.

Mobbin web research, viewed as previews only. No proprietary screens, artwork or code ship with the app. The table includes future directions.

| Reference | Decision |
| --- | --- |
| [Superhuman Mail inbox](https://mobbin.com/screens/ff1ecafd-a234-4528-bd5d-bcf29f7d0029?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Preserve sender, subject and time in a compact scan line. Our separate reading pane keeps the list visible. |
| [Superhuman Mail confirmation](https://mobbin.com/screens/f6e204ca-c4b1-4e29-af53-c71495ffc080?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Interrupt high-impact actions with a focused dialog. Our checklist binds approval to individual messages. |
| [ClickUp](https://mobbin.com/screens/27365f31-3c50-4b93-8e0e-a044451e0d14?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Place contextual tools next to the prompt. A small + menu teaches supported commands. |
| [ClickUp](https://mobbin.com/screens/e57dad77-db0c-4c80-9cc1-d38ae9dfe044?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Show the actor and result together in history. Use a separate preflight dialog for consent. |
| [ClickUp](https://mobbin.com/screens/52aa60b5-f945-43a5-84dd-3bd576c6cca4?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Keep account setup separate from mailbox filters. The returned screen was email integration settings. |
| [FLORA](https://mobbin.com/screens/c42ddcdf-7392-43e5-a30f-f9d4d7015a15?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Reserve a graph canvas for later branching workflows. Simple rules should remain keyboard-editable. |
| [Programa](https://mobbin.com/screens/15c595c3-5c0a-4c64-82c1-f88cf5a44499?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Use explicit per-service connection actions when providers are available. |
| [Programa](https://mobbin.com/screens/1f0dc8ab-9148-4ede-8b01-fb8882d88754?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Keep private annotations visually separate from outgoing text. |
| [ClickUp](https://mobbin.com/screens/3006e745-1244-4b43-a7f7-38fdcb992785?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Offer model choice in context when multiple models actually exist. |
| [ClickUp](https://mobbin.com/screens/22fd3d97-880a-40ee-a92c-9a906b53eecf?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Use time and status in the activity feed. Keep notifications quiet until attention is needed. |
| [Front](https://mobbin.com/screens/8581a33d-0fee-4596-88f7-de00a2ccc034?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Offer explicit account choice before requesting scopes in a future onboarding flow. |
| [Superhuman Mail](https://mobbin.com/screens/5fe817b0-a251-4662-9571-14b69c874157?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Leave space when the inbox is empty. Avoid competing with the last task. |
| [Bonsai](https://mobbin.com/screens/9ac215d0-36c7-489c-8c66-62c7db75a791?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Use row checkboxes and a selection count. This reference shows a company list. |
| [Superhuman Docs](https://mobbin.com/screens/9b2afe85-a016-4caa-8f10-ba9d3db97973?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) | Keep source context available beside proposed actions. The main prompt stays central. |

Search and filtering use familiar keyboard and tab patterns. Rich query builders, notification routing and workflow configuration need separate usability studies.

## Mail identity

[folk sender settings](https://mobbin.com/screens/3ba5d713-df76-401e-9b5b-21cbb90d4427?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) groups sender names and addresses with a separate add action. iClare combines that hierarchy with a top-bar switcher, unread counts, an explicit unified scope and a palette beside each address. Identity and access are separate. A mailbox color is only a cue. Confirmations include the address as text.

## New message dialog

[Attio](https://mobbin.com/screens/c9e01f1e-f936-4f81-bb41-3fbbdce1e7cd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows a centered composer, aligned addressing rows, optional copies and a bottom action strip. [Superhuman Mail](https://mobbin.com/screens/28015fb0-2df9-4c7f-a6de-534bb84067c6?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) leaves the writing area unboxed and groups actions beneath it. We retained our own envelope, account identity, palette, local templates and explicit draft saving. Formatting and attachments sit next to the message, with a separate review step for simulated sending. The window opens wider and expands without leaving the mailbox.

## Writing assistance

[Pipedrive](https://mobbin.com/screens/b5baec3a-d198-46fd-8b21-1d0b123334dd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) separates a generated suggestion from the message and includes tone and length controls. [Rox](https://mobbin.com/screens/749b3cd2-579f-420d-9ea6-71a3135b42c5?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) keeps a draft visible beside suggestions. iClare places an editable suggestion above the current draft. The second microphone targets instructions while the toolbar microphone appends to the body. A transcript review separates speech recognition from command execution.

## Personal AI settings

[Braintrust](https://mobbin.com/screens/df7dc902-f414-4799-80e0-6c0b833d0fe0?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the distinction between a recognizable provider and its configuration status. [Cohere](https://mobbin.com/screens/57fe2433-aebd-4d9d-bcbd-fe4063272b8d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed masked credential entry. iClare uses an empty replacement field after saving, separate writing and voice choices, and an explicit review step before external processing.

## Read-only mail connections

[Bonsai](https://mobbin.com/screens/e7a8c6c9-efdd-474c-a749-c0fd9695acfb?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the account, connection state and last-sync details. [folk](https://mobbin.com/screens/c59f10db-7033-40a8-a2e2-5d2e3c7c17d4?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the empty setup state. iClare distinguishes a local setup from an example and separates SMTP verification from mailbox reading.

## Unified mail

Revisited the two Superhuman Mail screens above via Mobbin. The compact list keeps sender and time visible during selection. Address text accompanies the color dot to avoid relying on color alone. The narrow layout switches between list and reader. The review dialog shows every recipient, including blind copies, and separates editing from final submission. Hosted previews label fictional data and use a distinct simulated confirmation.

## Inbox agent

The [ClickUp introduction](https://mobbin.com/screens/5fed6928-bb29-4df3-aceb-ad6dd5d8a15c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed a single, focused permission choice before the first command. [Retool agent settings](https://mobbin.com/screens/be30863d-a37c-433a-8a92-a5ff717f72c6?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the persistent account and capability context. iClare separates task batches and activity into tabs to keep the same controls available on mobile.

## First launch

Reviewed [Superhuman Mail onboarding on Mobbin](https://mobbin.com/flows/9831251a-d6a9-4517-a763-f2098f5edd4b?tab=screens). A visible progress indicator and separate AI decision reduce the amount to consider at each step. iClare adds a direct demo entry, bilingual navigation, local theme previews and a final settings review. All illustrations use the existing iClare assets and local icons.

## Product website

Mobbin website sections reviewed for the launch page include [Notion Mail](https://mobbin.com/sites/sections/924ca64a-7ebb-42d4-8684-3c4bc07bb361), [Podia](https://mobbin.com/sites/sections/15996827-1ff1-49a4-ac5f-1deac5a758f2) and [beehiiv](https://mobbin.com/sites/sections/c515b13d-2363-433b-b851-626224764c72). The centered headline and inbox preview come from the first pattern. The other two showed how an illustrated mail cue can frame the product. iClare uses original paper planes, a generated cloudscape and a working fictional mailbox. No reference screenshots ship.

The website uses transparent provider artwork with text labels and Fluent Color illustrations for actions. Tabler remains for small controls. The ecosystem distinguishes Innovaly from 360 and Health. See website/README.md for provenance and the provisional Health symbol.

### Connected inbox rules

[ClickUp rule editor on Mobbin](https://mobbin.com/screens/dface2d7-6dd1-4530-a0b7-069df5aca6df?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) separates the trigger, condition and action and summarizes the result before creation. We use a vertical sequence for narrow inbox layouts, an account selector and a dedicated permission review. Activity keeps provider approvals separate from editing. No external artwork is included.

## Inline voice and writing

The public [Front composition reference](https://mobbin.com/explore/screens/b3c29b26-9e7e-4dcb-9fe3-c90e1e3078c6) informed keeping the editor and toolbar visible. The [voice control reference](https://mobbin.com/explore/screens/5612d3c4-3190-4847-aa95-4954a428b542) informed the direct stop action. Handy informed capture and insertion, Inbox Zero informed reviewed rule requests. No reference screens or application code were copied.

## Desktop writing and dictation · 0.18.0

Public Mobbin references [Perplexity audio input](https://mobbin.com/explore/screens/96e64257-d426-472d-98bb-e29bbb551086), [ChatGPT voice input](https://mobbin.com/explore/screens/5612d3c4-3190-4847-aa95-4954a428b542) and [Front composer](https://mobbin.com/explore/screens/b3c29b26-9e7e-4dcb-9fe3-c90e1e3078c6) informed visible recording feedback and keeping writing tools near the draft. Original local UI with a microphone-driven level history, reduced motion, an inline transcript and a compact instruction field. No reference artwork is bundled.

## 1 · Bandeja

- [Superhuman Mail](https://mobbin.com/screens/f6e204ca-c4b1-4e29-af53-c71495ffc080?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Las fechas ocupan el extremo de cada fila. Separamos la fecha y el estado de lectura del asunto.
- [Notion Mail](https://mobbin.com/screens/6cbf9d6c-b0d2-4d89-9ee5-57bbd6fec0cf?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Carpetas, bandeja y mensaje permanecen visibles a la vez. Adoptamos esa estructura en ventanas anchas.
- [Mailchimp](https://mobbin.com/screens/4f60d2cd-f5c5-4d5b-aa75-03b7b5157710?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). La búsqueda se mantiene sobre la lista. Separamos el filtro local de las consultas en el servidor.

## 2 · Redacción

- [Plain](https://mobbin.com/screens/afdef86e-17c2-435d-b3ae-576cd8b5d704?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Los destinatarios y adjuntos se mantienen junto al editor. Integramos los archivos en la respuesta.
- [Superhuman Mail](https://mobbin.com/screens/924681d4-6798-4199-8f93-7abe8f17b0bc?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). El hilo queda sobre el texto editable y la programación junto a enviar. Ofrecemos también abrir en ventana.
- [Lightfield](https://mobbin.com/screens/55e8b7b9-d906-4aaf-b61c-d81238d81223?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). El contexto del mensaje permanece visible. La cita se conserva plegada y se puede retirar.

## 3 · Mis respuestas

- [Outseta](https://mobbin.com/screens/0933d48a-4fe1-411a-9509-3cbe186a7bcf?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Las plantillas tienen su propia lista. Añadimos nombre, carpeta y atajo.
- [HoneyBook](https://mobbin.com/screens/5c6c3313-c6ff-42fd-ad31-b7a664f7d30b?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). La respuesta de ausencia se lee antes de activarla. Mostramos texto y fechas junto a la configuración.
- [Superhuman Mail](https://mobbin.com/screens/d03d0bfe-fc54-4bf2-829f-69b4b8464c1d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Las fechas limitan la respuesta de ausencia. El texto de vacaciones exige confirmación específica.

## 4 · IA

- [Linktree](https://mobbin.com/screens/c50e888f-46d4-4962-838e-4a1dc80abfa9?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Vista previa junto a la configuración y acciones de prueba.
- [Delphi](https://mobbin.com/screens/8a7bfb60-8400-4ee9-808e-72488812036c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Separar preferencias de escritura del selector de proveedor.
- [Linear](https://mobbin.com/screens/c95251bf-9126-4817-8d30-934fe1bc59f0?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Instrucciones editables y versiones recuperables.

## 5 · Agentes

- [Stripe](https://mobbin.com/screens/a8c1b956-d526-4027-a1e0-4a30dcd4e385?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Orden de pasos visible y acciones delimitadas.
- [Productboard](https://mobbin.com/screens/7ec4d796-1533-4106-8fca-aca5c3a1ff80?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Separar cuándo, filtro y efectos para poder revisarlos.
- [Trello](https://mobbin.com/screens/f43cc89d-357c-4399-bde6-d7e53129f611?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Catálogo de acciones con selección y vista previa.

## 6 · Primer uso y Windows

- [Zoho CRM](https://mobbin.com/screens/af2e3783-f284-4f8b-be98-dcc10c7ca2e1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Mostrar la cuenta y el estado antes de los ajustes detallados.
- [ClickUp](https://mobbin.com/screens/066eba12-b8bb-47a9-9ad5-29557d2ed03b?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Identificar al proveedor sin ofrecer un acceso OAuth sin configurar.
- [Klaviyo](https://mobbin.com/screens/17e9b47c-7480-4686-8486-560d2edd97be?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Separar entrada y salida opcional con controles de verificación.

## 7 · Búsquedas guardadas

- [Mailchimp](https://mobbin.com/screens/ac68d596-acfc-427f-96ea-0b574e1380ce?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Filtros próximos a la lista de conversaciones.
- [Teachable](https://mobbin.com/screens/75af12bd-c36b-45e8-8c02-08968330badd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Separar asunto y remitente con una opción para limpiar.
- [Superhuman Mail](https://mobbin.com/screens/e8be3d78-8d40-44fd-81aa-6e4700d6d8c3?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Recuperar una consulta sin perder la carpeta y limitar el espacio de los controles.

## 10 · Actividad de los agentes

- [Productboard](https://mobbin.com/screens/e62f8644-2c53-43d3-8c49-f2563361340a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). La actividad muestra fecha y estado junto al mensaje de origen.
- [incident.io](https://mobbin.com/screens/a42143a6-b342-4116-8541-845968594147?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Las tareas por aprobar se distinguen de las que esperan lectura.
- [Snowflake](https://mobbin.com/screens/ad4cad64-a7ce-44d9-8be6-ffe9ceb1619f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Una lectura fallida permite volver a intentarlo. Una escritura incierta queda para verificación.

## 11 · Facturas y documentos

- [Programa](https://mobbin.com/screens/894fa80b-0eeb-460b-a82e-dcca7758d5fc?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Se comparan subtotal, descuento, impuesto y total con importes enteros en centavos.
- [Bonsai](https://mobbin.com/screens/48fe9774-3ce8-4e84-9541-1873fbfaef9f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). Se agrupan la moneda, el total y la fecha de vencimiento.
- [Contra](https://mobbin.com/screens/7d7cc53c-bc85-4408-afa5-c872779a7fe4?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). El documento se identifica por nombre. El lector muestra el origen y permite volver al mensaje.
