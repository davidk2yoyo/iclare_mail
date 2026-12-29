import { useEffect, useRef } from "react";
import type { ReactNode, ComponentProps } from "react";
import { X } from "lucide-react";
export function IconButton({
  label,
  children,
  ...props
}: ComponentProps<"button"> & { label: string }) {
  return (
    <button className="icon" aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}
export function Avatar({ name }: { name: string }) {
  // The whole name picks the colour, so people sharing an initial differ.
  let sum = 0;
  for (const c of name) sum = (sum * 31 + c.charCodeAt(0)) % 9973;
  return (
    <span aria-hidden className={"avatar a" + (sum % 7)}>
      {name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
  exit,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  exit: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <div>
        <div className="line">
          <h2>{title}</h2>
          <IconButton label={exit} onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Waves() {
  return (
    <svg
      className="waves"
      viewBox="0 0 1300 460"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="sea">
          <stop stopColor="#4483ff" />
          <stop offset=".25" stopColor="#62c9ff" />
          <stop offset=".5" stopColor="#72afff" stopOpacity=".04" />
          <stop offset=".8" stopColor="#628aff" />
          <stop offset="1" stopColor="#11cefa" />
        </linearGradient>
      </defs>
      {Array.from({ length: 52 }, (_, i) => (
        <path
          key={i}
          fill="none"
          stroke="url(#sea)"
          strokeWidth=".95"
          opacity={0.17 + i * 0.004}
          d={`M-10 ${137 + i * 3.6} C 140 ${139 + i * 1.1} 207 ${350 + i * 2.5} 555 ${231 + i * 0.6} S 844 ${105 + i * 4.9} 1015 ${207 + i * 2.3} S 1195 ${120 + i * 4.3} 1320 ${132 + i * 2.3}`}
        />
      ))}
    </svg>
  );
}
