# iClare Mail · Seguimiento

Rama de revisión fix/desktop-super-mail desde 23e1f05. El documento vigente es PROMPT_MAESTRO.md. Se conserva el archivo anterior local sin usarlo. Sin cuentas reales ni publicación.

## 1 · Bandeja

Implementado en escritorio para una cuenta IMAP seleccionada. Carpetas, selección y acciones, fecha contextual, búsqueda con filtros, conversaciones por identificador de la página activa, atajos, avisos y posponer. La vista móvil alterna lista y lectura. IMAP IDLE se combina con la actualización periódica. La caché cifrada de los últimos 100 mensajes expira en 24 horas. Se verificaron las 82 pruebas previas y dos nuevas con transporte ficticio. Deshacer movimientos depende de MOVE y la correspondencia de identificadores devuelta por el servidor. Pendiente validar avisos de WebView2, filtros y cortes con servidores reales. La búsqueda de archivos comprueba la estructura de mensajes multipart por página.

## 2 · Redacción

Ficticio y verificado. Recuperación de borrador en SQLite cifrado, referencias, adjuntos, cancelar antes de salir y una sola entrega incluso ante incertidumbre. La acción principal pasó de dos confirmaciones a Enviar y Deshacer, con confirmación ante riesgo. Guardado a los 500 ms, borradores hasta 14 días. Programar requiere la app abierta. Tras más de un minuto de retraso se recupera como borrador. Pendiente comprobar las políticas de copia en Enviados y límites de cada proveedor.

## 3 · Mis respuestas

Perfiles por cuenta, contacto, dominio y tipo. Ajustes cifrados y ocho versiones restaurables. Se verificó la prioridad, las variables, la restauración y una respuesta de vacaciones por remitente con bloqueo de listas y robots en simulación. Las sugerencias deterministas se pueden editar antes de usar la IA. La interpretación del estilo con modelos reales sigue pendiente. El borrador por aprobar se integra en la fase 5.

## 4 · IA

runTask valida propuestas y limita la reparación a un intento. Permisos cifrados revocables en Mis respuestas. Catálogo público de Nebius consultado para [Lightning](https://nebius.com/models/nvidia/Nemotron-3_5-Lightning) y [Super VL](https://nebius.com/models/nvidia/Nemotron-3.5-Super-VL), sin solicitudes de pago. Análisis local de texto PDF en proceso de trabajo limitado, sin OCR. Resumen del hilo con hasta ocho mensajes de la página activa. El simulador de planificación ahora devuelve propuestas JSON válidas. Se comprueba aparte el rechazo de resultados inválidos.

## 5 · Agentes

Una entrada en la bandeja de escritorio. Las reglas y seguimientos anteriores conservan su almacenamiento y siguen accesibles. Flujos IMAP cifrados, revisión individual de cambios, extracción de PDF y recordatorio con exportación. El simulador produjo un solo borrador y un recordatorio, rechazó la instrucción en el correo y no repitió una escritura incierta. El seguimiento usa la marca de respuesta IMAP y el historial de respuestas locales entre 5 y 14 días. Otro cliente puede omitir esa marca. El informe de viernes reúne enlaces de la semana en la ventana actual. La actividad conserva un máximo de 250 registros por 14 días.

## 6 · Primer uso y Windows

Detección local de Gmail, iCloud, Yahoo y Outlook. OAuth con renovación y giro del token solo en el almacén cifrado de escritorio. Microsoft requiere retirada del consentimiento desde su portal. Icono de bandeja e inicio con Windows voluntario en el menú nativo. Copia limitada a ajustes de presentación. Sin instalación sobre el equipo del propietario. Pendiente CI del instalador y prueba con cuentas reales.

## Revisión de integración

Se separó la vista de lectura en LiveReader. Las búsquedas con filtro de adjuntos conservan el cursor aun si la página filtrada queda vacía. La planificación asistida propone pasos de un vocabulario cerrado. Una propuesta nunca activa el agente. Pausar todo en una cuenta suspende los agentes, las reglas y la respuesta de ausencia. Las reglas antiguas se reanudan una a una. Se probó check:mail con 91 casos de Node y el recorrido de escritorio en Chrome. Se siguen comprobando los artefactos nativos.
