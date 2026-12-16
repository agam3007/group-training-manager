import { useEffect, useRef, useState } from "react";

/**
 * A small panel opened from a button on a session block: fixed over the page (rendered in a portal by the caller), so a
 * small block never cuts it. Closes on a click outside, Esc, or when the board scrolls under it.
 */
export function useFloatingPop(width: number, height: number) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!ref.current?.contains(n) && !popRef.current?.contains(n)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onScroll = (e: Event) => !popRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  /** toggle from the trigger; the click never reaches the block under it (that opens the session window) */
  const toggle = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
      const top = r.bottom + 6 + height > window.innerHeight ? Math.max(8, r.top - height - 6) : r.bottom + 6;
      setPos({ top, left });
    }
    setOpen((o) => !o);
  };

  /** props for the panel: placed, and its events stay out of the block (a portal still bubbles React events) */
  const popProps = {
    ref: popRef,
    style: { top: pos.top, left: pos.left },
    onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
    onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
    onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation(),
    onDragStart: (e: React.SyntheticEvent) => e.preventDefault(),
  };

  return { open, setOpen, ref, toggle, popProps };
}
