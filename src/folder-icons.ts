// SPDX-License-Identifier: Apache-2.0
// Local icon catalog, app color tones, strict validation and name suggestions
// for personal IMAP folders. Shared by the desktop server and the UI.

export const folderGroups = [
  { id: "work", en: "Work", es: "Trabajo" },
  { id: "money", en: "Money", es: "Dinero" },
  { id: "clients", en: "Clients", es: "Clientes" },
  { id: "travel", en: "Travel", es: "Viajes" },
  { id: "home", en: "Home", es: "Casa" },
  { id: "shopping", en: "Shopping", es: "Compras" },
  { id: "health", en: "Health", es: "Salud" },
  { id: "study", en: "Studies", es: "Estudios" },
  { id: "projects", en: "Projects", es: "Proyectos" },
] as const;

export type FolderGroupId = (typeof folderGroups)[number]["id"];

export const folderColors = [
  { id: "blue", en: "Blue", es: "Azul" },
  { id: "teal", en: "Teal", es: "Turquesa" },
  { id: "green", en: "Green", es: "Verde" },
  { id: "orange", en: "Orange", es: "Naranja" },
  { id: "red", en: "Red", es: "Rojo" },
  { id: "pink", en: "Pink", es: "Rosa" },
  { id: "purple", en: "Purple", es: "Morado" },
  { id: "gray", en: "Slate", es: "Gris" },
] as const;

export type FolderColor = (typeof folderColors)[number]["id"];

type IconSpec = {
  readonly id: string;
  readonly group: FolderGroupId;
  readonly en: string;
  readonly es: string;
  readonly color: FolderColor;
  /** Words used to search and to propose (never auto-apply) an icon. */
  readonly terms: readonly string[];
};

export const folderIcons = [
  // Work / Trabajo
  {
    id: "briefcase",
    group: "work",
    en: "Work",
    es: "Trabajo",
    color: "blue",
    terms: ["trabajo", "work", "empleo", "job", "laboral", "empresa", "company", "rrhh", "hr"],
  },
  {
    id: "building",
    group: "work",
    en: "Office",
    es: "Oficina",
    color: "gray",
    terms: ["oficina", "office", "sede", "despacho", "edificio", "corporativo", "corporate"],
  },
  {
    id: "calendar",
    group: "work",
    en: "Meetings",
    es: "Reuniones",
    color: "blue",
    terms: ["reunion", "reuniones", "meeting", "meetings", "agenda", "cita", "citas", "evento", "eventos"],
  },
  {
    id: "file-text",
    group: "work",
    en: "Documents",
    es: "Documentos",
    color: "gray",
    terms: ["documento", "documentos", "document", "documents", "contrato", "contratos", "contract", "contracts", "legal", "papel", "papeles", "acta", "actas"],
  },
  {
    id: "laptop",
    group: "work",
    en: "Laptop",
    es: "Equipo",
    color: "blue",
    terms: ["equipo", "portatil", "laptop", "sistemas", "soporte tecnico", "ti", "hardware", "software"],
  },

  // Money / Dinero
  {
    id: "receipt",
    group: "money",
    en: "Invoices",
    es: "Facturas",
    color: "green",
    terms: ["factura", "facturas", "invoice", "invoices", "recibo", "recibos", "receipt", "receipts", "boleta", "cobro", "cobros", "impuesto", "impuestos", "tax", "taxes", "hacienda", "contabilidad", "accounting"],
  },
  {
    id: "wallet",
    group: "money",
    en: "Payments",
    es: "Pagos",
    color: "green",
    terms: ["pago", "pagos", "payment", "payments", "dinero", "money", "finanzas", "finance", "gasto", "gastos", "expenses", "nomina", "payroll", "presupuesto", "budget"],
  },
  {
    id: "landmark",
    group: "money",
    en: "Bank",
    es: "Banco",
    color: "green",
    terms: ["banco", "bancos", "bank", "banking", "cuenta bancaria", "transferencia", "transferencias", "hipoteca", "mortgage", "prestamo"],
  },
  {
    id: "credit-card",
    group: "money",
    en: "Cards",
    es: "Tarjetas",
    color: "teal",
    terms: ["tarjeta", "tarjetas", "card", "cards", "credito", "credit", "debito", "suscripcion", "suscripciones", "subscription", "subscriptions"],
  },
  {
    id: "piggy-bank",
    group: "money",
    en: "Savings",
    es: "Ahorros",
    color: "pink",
    terms: ["ahorro", "ahorros", "saving", "savings", "inversion", "inversiones", "investment", "fondo", "fondos"],
  },

  // Clients / Clientes
  {
    id: "users",
    group: "clients",
    en: "Clients",
    es: "Clientes",
    color: "blue",
    terms: ["cliente", "clientes", "client", "clients", "customer", "customers", "cuentas", "personas", "people", "equipo"],
  },
  {
    id: "handshake",
    group: "clients",
    en: "Deals",
    es: "Acuerdos",
    color: "teal",
    terms: ["acuerdo", "acuerdos", "deal", "deals", "venta", "ventas", "sales", "comercial", "propuesta", "propuestas", "proveedor", "proveedores", "vendors", "socios", "partners"],
  },
  {
    id: "user-check",
    group: "clients",
    en: "Contacts",
    es: "Contactos",
    color: "blue",
    terms: ["contacto", "contactos", "contact", "contacts", "lead", "leads", "prospecto", "prospectos"],
  },
  {
    id: "message-square",
    group: "clients",
    en: "Support",
    es: "Soporte",
    color: "teal",
    terms: ["soporte", "support", "ayuda", "help", "atencion", "ticket", "tickets", "consulta", "consultas", "reclamo", "reclamos"],
  },
  {
    id: "award",
    group: "clients",
    en: "VIP",
    es: "Destacados",
    color: "orange",
    terms: ["vip", "clave", "prioritario", "prioritarios", "importante", "importantes", "important", "premio", "premios"],
  },

  // Travel / Viajes
  {
    id: "plane",
    group: "travel",
    en: "Flights",
    es: "Vuelos",
    color: "teal",
    terms: ["vuelo", "vuelos", "flight", "flights", "viaje", "viajes", "travel", "trips", "aerolinea", "avion", "vacaciones", "holidays", "vacation"],
  },
  {
    id: "map-pin",
    group: "travel",
    en: "Places",
    es: "Destinos",
    color: "red",
    terms: ["destino", "destinos", "lugar", "lugares", "place", "places", "mapa", "ruta", "rutas", "ciudad"],
  },
  {
    id: "luggage",
    group: "travel",
    en: "Trips",
    es: "Equipaje",
    color: "orange",
    terms: ["equipaje", "maleta", "luggage", "escapada", "turismo", "reserva", "reservas", "booking", "bookings"],
  },
  {
    id: "car",
    group: "travel",
    en: "Transport",
    es: "Transporte",
    color: "gray",
    terms: ["transporte", "transport", "coche", "auto", "carro", "vehiculo", "taller", "gasolina", "peaje", "parking"],
  },
  {
    id: "hotel",
    group: "travel",
    en: "Hotels",
    es: "Hoteles",
    color: "purple",
    terms: ["hotel", "hoteles", "hotels", "alojamiento", "hospedaje", "estancia", "airbnb"],
  },

  // Home / Casa
  {
    id: "home",
    group: "home",
    en: "Home",
    es: "Casa",
    color: "orange",
    terms: ["casa", "home", "hogar", "vivienda", "piso", "departamento", "apartamento", "house"],
  },
  {
    id: "key",
    group: "home",
    en: "Rent & keys",
    es: "Alquiler",
    color: "orange",
    terms: ["alquiler", "renta", "rent", "llave", "llaves", "keys", "arriendo", "inmobiliaria", "comunidad"],
  },
  {
    id: "wrench",
    group: "home",
    en: "Repairs",
    es: "Arreglos",
    color: "gray",
    terms: ["arreglo", "arreglos", "reparacion", "reparaciones", "repair", "repairs", "mantenimiento", "maintenance", "obra", "obras"],
  },
  {
    id: "zap",
    group: "home",
    en: "Utilities",
    es: "Servicios",
    color: "orange",
    terms: ["luz", "agua", "gas", "internet", "fibra", "electricidad", "servicios", "utilities", "suministros", "telefono"],
  },
  {
    id: "heart",
    group: "home",
    en: "Family",
    es: "Familia",
    color: "pink",
    terms: ["familia", "family", "personal", "amigos", "friends", "hijos", "padres", "pareja", "boda"],
  },

  // Shopping / Compras
  {
    id: "shopping-bag",
    group: "shopping",
    en: "Shopping",
    es: "Compras",
    color: "orange",
    terms: ["compra", "compras", "shopping", "tienda", "tiendas", "store", "mercado", "supermercado"],
  },
  {
    id: "package",
    group: "shopping",
    en: "Deliveries",
    es: "Envíos",
    color: "orange",
    terms: ["envio", "envios", "paquete", "paquetes", "package", "packages", "delivery", "deliveries", "entrega", "entregas", "mensajeria"],
  },
  {
    id: "tag",
    group: "shopping",
    en: "Offers",
    es: "Ofertas",
    color: "pink",
    terms: ["oferta", "ofertas", "offer", "offers", "descuento", "descuentos", "cupon", "cupones", "promo", "promociones", "rebajas"],
  },
  {
    id: "gift",
    group: "shopping",
    en: "Gifts",
    es: "Regalos",
    color: "pink",
    terms: ["regalo", "regalos", "gift", "gifts", "cumpleanos", "navidad", "christmas", "birthday"],
  },
  {
    id: "truck",
    group: "shopping",
    en: "Orders",
    es: "Pedidos",
    color: "teal",
    terms: ["pedido", "pedidos", "order", "orders", "logistica", "logistics", "despacho", "envio"],
  },

  // Health / Salud
  {
    id: "heart-pulse",
    group: "health",
    en: "Health",
    es: "Salud",
    color: "red",
    terms: ["salud", "health", "bienestar", "wellness", "clinica", "hospital", "analisis"],
  },
  {
    id: "stethoscope",
    group: "health",
    en: "Doctor",
    es: "Médico",
    color: "red",
    terms: ["medico", "medicos", "doctor", "doctors", "consulta medica", "dentista", "dentist", "pediatra", "cita medica"],
  },
  {
    id: "pill",
    group: "health",
    en: "Pharmacy",
    es: "Farmacia",
    color: "red",
    terms: ["farmacia", "pharmacy", "receta", "medicina", "medicamento", "medicamentos"],
  },
  {
    id: "shield",
    group: "health",
    en: "Insurance",
    es: "Seguros",
    color: "blue",
    terms: ["seguro", "seguros", "insurance", "poliza", "polizas", "seguridad", "security", "garantia", "garantias"],
  },
  {
    id: "dumbbell",
    group: "health",
    en: "Fitness",
    es: "Deporte",
    color: "green",
    terms: ["deporte", "deportes", "sport", "sports", "gimnasio", "gym", "fitness", "entrenamiento"],
  },

  // Studies / Estudios
  {
    id: "graduation-cap",
    group: "study",
    en: "Studies",
    es: "Estudios",
    color: "purple",
    terms: ["estudio", "estudios", "study", "studies", "universidad", "university", "colegio", "escuela", "school", "master", "clase", "clases", "beca", "formacion"],
  },
  {
    id: "book-open",
    group: "study",
    en: "Courses",
    es: "Cursos",
    color: "purple",
    terms: ["curso", "cursos", "course", "courses", "taller", "talleres", "certificado", "certificados", "capacitacion", "training"],
  },
  {
    id: "notebook",
    group: "study",
    en: "Notes",
    es: "Apuntes",
    color: "blue",
    terms: ["apunte", "apuntes", "nota", "notas", "note", "notes", "resumen", "resumenes", "diario"],
  },
  {
    id: "library",
    group: "study",
    en: "Reading",
    es: "Lecturas",
    color: "teal",
    terms: ["lectura", "lecturas", "reading", "libro", "libros", "book", "books", "boletin", "boletines", "newsletter", "newsletters", "articulos"],
  },
  {
    id: "lightbulb",
    group: "study",
    en: "Ideas",
    es: "Ideas",
    color: "orange",
    terms: ["idea", "ideas", "inspiracion", "borrador", "investigacion", "research", "pendiente", "pendientes"],
  },

  // Projects / Proyectos
  {
    id: "folder-kanban",
    group: "projects",
    en: "Projects",
    es: "Proyectos",
    color: "purple",
    terms: ["proyecto", "proyectos", "project", "projects", "tablero", "sprint", "plan", "planes", "roadmap"],
  },
  {
    id: "rocket",
    group: "projects",
    en: "Launches",
    es: "Lanzamientos",
    color: "purple",
    terms: ["lanzamiento", "lanzamientos", "launch", "launches", "campana", "campanas", "marketing", "startup", "crecimiento", "growth"],
  },
  {
    id: "target",
    group: "projects",
    en: "Goals",
    es: "Objetivos",
    color: "red",
    terms: ["objetivo", "objetivos", "goal", "goals", "meta", "metas", "estrategia", "kpi", "trimestre"],
  },
  {
    id: "code",
    group: "projects",
    en: "Code",
    es: "Código",
    color: "teal",
    terms: ["codigo", "code", "dev", "desarrollo", "development", "github", "api", "servidor", "servidores", "hosting", "dominios", "web"],
  },
  {
    id: "palette",
    group: "projects",
    en: "Design",
    es: "Diseño",
    color: "pink",
    terms: ["diseno", "design", "marca", "brand", "creativo", "arte", "fotos", "media", "video"],
  },
] as const satisfies readonly IconSpec[];

export type FolderIconId = (typeof folderIcons)[number]["id"];

export type FolderStyle = {
  icon?: FolderIconId;
  color?: FolderColor;
};

const iconSet = new Set<string>(folderIcons.map((i) => i.id));
const colorSet = new Set<string>(folderColors.map((c) => c.id));
const groupMap = new Map(folderGroups.map((g) => [g.id, g]));

export function isFolderIcon(value: unknown): value is FolderIconId {
  return typeof value === "string" && iconSet.has(value);
}

export function isFolderColor(value: unknown): value is FolderColor {
  return typeof value === "string" && colorSet.has(value);
}

/**
 * Validate an incoming icon/color pair. Empty strings or null/undefined clear
 * that field. Unknown values throw "invalid".
 */
export function parseFolderStyle(input: {
  icon?: unknown;
  color?: unknown;
}): FolderStyle | null {
  const iconRaw = input?.icon;
  const colorRaw = input?.color;
  let icon: FolderIconId | undefined;
  let color: FolderColor | undefined;
  if (iconRaw !== undefined && iconRaw !== null && iconRaw !== "") {
    if (!isFolderIcon(iconRaw)) throw Error("invalid");
    icon = iconRaw;
  }
  if (colorRaw !== undefined && colorRaw !== null && colorRaw !== "") {
    if (!isFolderColor(colorRaw)) throw Error("invalid");
    color = colorRaw;
  }
  if (!icon && !color) return null;
  return { ...(icon ? { icon } : {}), ...(color ? { color } : {}) };
}

function cleanStyle(raw: unknown): FolderStyle | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const icon = isFolderIcon(record.icon) ? record.icon : undefined;
  const color = isFolderColor(record.color) ? record.color : undefined;
  if (!icon && !color) return undefined;
  return { ...(icon ? { icon } : {}), ...(color ? { color } : {}) };
}

/** Attach saved styles only to personal, selectable folders. */
export function decorateFolders<
  T extends { path: string; role: string; closed?: boolean },
>(
  list: readonly T[],
  styles?: Record<string, unknown> | null,
): Array<T & FolderStyle> {
  return list.map((f) => {
    const base = { ...f } as T & FolderStyle;
    delete base.icon;
    delete base.color;
    if (f.role !== "custom" || f.closed || !styles || !Object.hasOwn(styles, f.path))
      return base;
    const style = cleanStyle(styles[f.path]);
    return style ? { ...base, ...style } : base;
  });
}

/** Follow a folder and its subfolders when renamed or moved to another parent. */
export function renameFolderStyles(
  styles: Record<string, FolderStyle>,
  from: string,
  to: string,
  delimiter?: string,
): Record<string, FolderStyle> {
  const next: Record<string, FolderStyle> = {};
  const prefix = delimiter ? from + delimiter : "";
  for (const [key, value] of Object.entries(styles)) {
    const valid = cleanStyle(value);
    if (!valid) continue;
    if (key === from) next[to] = valid;
    else if (prefix && key.startsWith(prefix))
      next[to + key.slice(from.length)] = valid;
    else next[key] = valid;
  }
  return next;
}

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();

const wordsOf = (text: string) =>
  normalize(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Filter the icon catalog by English/Spanish names, group names or keywords. */
export function searchFolderIcons(query: string) {
  const q = normalize(query);
  if (!q) return [...folderIcons];
  const parts = q.split(/\s+/).filter(Boolean);
  return folderIcons.filter((item) => {
    const group = groupMap.get(item.group);
    const haystack = normalize(
      [
        item.en,
        item.es,
        group?.en ?? "",
        group?.es ?? "",
        ...item.terms,
      ].join(" "),
    );
    return parts.every((p) => haystack.includes(p));
  });
}

/**
 * Propose an icon and tone from a folder's leaf name.
 * Never applied automatically — only offered as a suggestion in the picker.
 */
export function suggestFolderStyle(
  name: string,
): { icon: FolderIconId; color: FolderColor } | undefined {
  const norm = normalize(name);
  if (!norm) return undefined;
  const words = new Set(wordsOf(name));
  if (!words.size) return undefined;
  for (const item of folderIcons) {
    for (const term of item.terms) {
      const t = normalize(term);
      if (t.includes(" ")) {
        if (norm.includes(t)) return { icon: item.id, color: item.color };
      } else if (words.has(t)) {
        return { icon: item.id, color: item.color };
      }
    }
  }
  return undefined;
}
