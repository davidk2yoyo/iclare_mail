// SPDX-License-Identifier: Apache-2.0
import { useId, useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  Car as CarIcon,
  Check,
  Code2,
  CreditCard,
  Dumbbell,
  FileText,
  Folder as FolderIcon,
  FolderKanban,
  Gift,
  GraduationCap,
  Handshake,
  Heart,
  HeartPulse,
  Home,
  Hotel,
  KeyRound,
  Landmark,
  Laptop,
  Library,
  Lightbulb,
  Luggage,
  MapPin,
  MessageSquare,
  NotebookPen,
  Package,
  Palette,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  Rocket,
  RotateCcw,
  Shield,
  ShoppingBag,
  Sparkles,
  Stethoscope,
  Tag,
  Target,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { leafName, type Folder } from "./mail-tools";
import {
  folderColors,
  folderGroups,
  folderIcons,
  isFolderColor,
  isFolderIcon,
  searchFolderIcons,
  suggestFolderStyle,
  type FolderColor,
  type FolderIconId,
} from "./folder-icons";
import { Panel } from "./FolderPicker";
import "./folder-icons.css";

const glyphMap: Record<FolderIconId, LucideIcon> = {
  briefcase: Briefcase,
  building: Building2,
  calendar: Calendar,
  "file-text": FileText,
  laptop: Laptop,
  receipt: Receipt,
  wallet: Wallet,
  landmark: Landmark,
  "credit-card": CreditCard,
  "piggy-bank": PiggyBank,
  users: Users,
  handshake: Handshake,
  "user-check": UserCheck,
  "message-square": MessageSquare,
  award: Award,
  plane: Plane,
  "map-pin": MapPin,
  luggage: Luggage,
  car: CarIcon,
  hotel: Hotel,
  home: Home,
  key: KeyRound,
  wrench: Wrench,
  zap: Zap,
  heart: Heart,
  "shopping-bag": ShoppingBag,
  package: Package,
  tag: Tag,
  gift: Gift,
  truck: Truck,
  "heart-pulse": HeartPulse,
  stethoscope: Stethoscope,
  pill: Pill,
  shield: Shield,
  dumbbell: Dumbbell,
  "graduation-cap": GraduationCap,
  "book-open": BookOpen,
  notebook: NotebookPen,
  library: Library,
  lightbulb: Lightbulb,
  "folder-kanban": FolderKanban,
  rocket: Rocket,
  target: Target,
  code: Code2,
  palette: Palette,
};

const iconById = new Map(folderIcons.map((item) => [item.id, item]));
const colorById = new Map(folderColors.map((item) => [item.id, item]));

export function FolderGlyph({
  folder,
  icon,
  color,
  size = 17,
  fallback: Fallback = FolderIcon,
}: {
  folder?: Folder;
  icon?: FolderIconId;
  color?: FolderColor;
  size?: number;
  fallback?: LucideIcon;
}) {
  const custom = !folder || (folder.role === "custom" && !folder.closed);
  const rawIcon = icon ?? (custom ? folder?.icon : undefined);
  const rawColor = color ?? (custom ? folder?.color : undefined);
  const validIcon = isFolderIcon(rawIcon) ? rawIcon : undefined;
  const validColor = isFolderColor(rawColor) ? rawColor : undefined;
  const Glyph = validIcon ? glyphMap[validIcon] : Fallback;
  return (
    <Glyph
      size={size}
      className="folderGlyph"
      data-folder-icon={validIcon}
      data-folder-color={validColor}
      aria-hidden="true"
    />
  );
}

export function FolderIconPicker({
  folder,
  error,
  tr,
  onSave,
  onClose,
}: {
  folder: Folder;
  error?: string;
  tr: Tr;
  onSave: (style: {
    icon?: FolderIconId;
    color?: FolderColor;
  }) => Promise<boolean>;
  onClose: () => void;
}) {
  const name = leafName(folder);
  const hasSaved = !!(folder.icon || folder.color);
  const [icon, setIcon] = useState<FolderIconId | undefined>(folder.icon);
  const [color, setColor] = useState<FolderColor | undefined>(folder.color);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const colorLabelId = useId();
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const suggestion = useMemo(() => suggestFolderStyle(name), [name]);
  const showSuggestion =
    !!suggestion && (suggestion.icon !== icon || suggestion.color !== color);
  const filtered = useMemo(() => searchFolderIcons(query), [query]);
  const grouped = useMemo(
    () =>
      folderGroups
        .map((group) => ({
          group,
          items: filtered.filter((item) => item.group === group.id),
        }))
        .filter((section) => section.items.length > 0),
    [filtered],
  );

  const colorChoices: Array<FolderColor | undefined> = [
    undefined,
    ...folderColors.map((c) => c.id),
  ];

  async function save(next: { icon?: FolderIconId; color?: FolderColor }) {
    if (busy) return;
    setBusy(true);
    const ok = await onSave(next);
    if (ok) onClose();
    else setBusy(false);
  }

  function moveColor(index: number, delta: number) {
    const next = (index + delta + colorChoices.length) % colorChoices.length;
    setColor(colorChoices[next]);
    radioRefs.current[next]?.focus();
  }

  const chosenIconSpec = icon ? iconById.get(icon) : undefined;
  const chosenColorSpec = color ? colorById.get(color) : undefined;
  const summaryParts = [
    chosenIconSpec ? tr(chosenIconSpec.en, chosenIconSpec.es) : undefined,
    chosenColorSpec ? tr(chosenColorSpec.en, chosenColorSpec.es) : undefined,
  ].filter(Boolean);

  const suggestedSpec = suggestion ? iconById.get(suggestion.icon) : undefined;

  return (
    <Panel
      cls="folderStyleDialog"
      title={tr("Change icon", "Cambiar icono")}
      close={onClose}
    >
      <div className="folderStylePreview">
        <span className="folderPreviewChip">
          <FolderGlyph icon={icon} color={color} size={18} />
          <strong title={folder.path}>{name}</strong>
        </span>
        <span className="folderPreviewMeta">
          {summaryParts.length
            ? summaryParts.join(" · ")
            : tr("Default icon", "Icono normal")}
        </span>
      </div>

      {showSuggestion && suggestion && suggestedSpec && (
        <div className="folderSuggestion">
          <span className="folderSuggestionInfo">
            <Sparkles size={14} aria-hidden="true" />
            <FolderGlyph
              icon={suggestion.icon}
              color={suggestion.color}
              size={16}
            />
            <span>
              {tr("Suggestion: ", "Sugerencia: ")}
              <b>{tr(suggestedSpec.en, suggestedSpec.es)}</b>
            </span>
          </span>
          <button
            type="button"
            className="folderSuggestionUse"
            disabled={busy}
            onClick={() => {
              setIcon(suggestion.icon);
              setColor(suggestion.color);
            }}
          >
            {tr("Use suggestion", "Usar sugerencia")}
          </button>
        </div>
      )}

      <div className="folderColorSection">
        <span id={colorLabelId} className="folderSectionTitle">
          {tr("Color (optional)", "Color (opcional)")}
        </span>
        <div
          className="folderColors"
          role="radiogroup"
          aria-labelledby={colorLabelId}
        >
          {colorChoices.map((tone, index) => {
            const checked = color === tone;
            const spec = tone ? colorById.get(tone) : undefined;
            const toneLabel = spec
              ? tr(spec.en, spec.es)
              : tr("No color", "Sin color");
            return (
              <button
                key={tone ?? "none"}
                ref={(el) => {
                  radioRefs.current[index] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={toneLabel}
                title={toneLabel}
                tabIndex={checked ? 0 : -1}
                className={"folderSwatch" + (!tone ? " neutral" : "")}
                data-folder-color={tone}
                disabled={busy}
                onClick={() => setColor(tone)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                    e.preventDefault();
                    moveColor(index, 1);
                  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                    e.preventDefault();
                    moveColor(index, -1);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    setColor(colorChoices[0]);
                    radioRefs.current[0]?.focus();
                  } else if (e.key === "End") {
                    e.preventDefault();
                    const last = colorChoices.length - 1;
                    setColor(colorChoices[last]);
                    radioRefs.current[last]?.focus();
                  }
                }}
              >
                {checked && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <input
        autoFocus
        type="search"
        className="folderIconSearch"
        aria-label={tr("Search icons", "Buscar iconos")}
        placeholder={tr(
          "Search icons (invoices, travel, clients…)",
          "Buscar iconos (facturas, viajes, clientes…)",
        )}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.preventDefault();
            e.stopPropagation();
            setQuery("");
          }
        }}
      />

      <div
        className="folderIconGroups"
        role="region"
        aria-label={tr("Icons", "Iconos")}
      >
        {grouped.map(({ group, items }) => (
          <section key={group.id} className="folderIconGroup">
            <h4>{tr(group.en, group.es)}</h4>
            <div className="folderIconGrid">
              {items.map((item) => {
                const selected = icon === item.id;
                const itemLabel = tr(item.en, item.es);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="folderIconOption"
                    aria-pressed={selected}
                    aria-label={itemLabel}
                    title={itemLabel}
                    disabled={busy}
                    onClick={() => setIcon(selected ? undefined : item.id)}
                  >
                    <FolderGlyph
                      icon={item.id}
                      color={selected ? color : undefined}
                      size={19}
                    />
                    <span>{itemLabel}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {!grouped.length && (
          <p className="folderIconEmpty" role="status">
            {tr(
              "No icons match your search.",
              "Ningún icono coincide con la búsqueda.",
            )}
          </p>
        )}
      </div>

      {error && <p role="alert">{error}</p>}

      <footer className="folderStyleFoot">
        <button
          type="button"
          className="folderReset"
          disabled={busy || (!hasSaved && !icon && !color)}
          onClick={() => {
            setIcon(undefined);
            setColor(undefined);
            if (hasSaved) void save({});
          }}
        >
          <RotateCcw size={15} aria-hidden="true" />
          {tr("Reset to default", "Volver al normal")}
        </button>
        <div className="folderStyleActions">
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={onClose}
          >
            {tr("Cancel", "Cancelar")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void save({ icon, color })}
          >
            {tr("Save", "Guardar")}
          </button>
        </div>
      </footer>
    </Panel>
  );
}
