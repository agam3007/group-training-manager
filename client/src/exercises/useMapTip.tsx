import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A small tooltip that follows the mouse over the body map. */
export function useMapTip() {
  const [tip, setTip] = useState<{ x: number; y: number; content: ReactNode } | null>(null);
  return {
    show: (e: React.MouseEvent, content: ReactNode) => setTip({ x: e.clientX, y: e.clientY, content }),
    hide: () => setTip(null),
    node: tip
      ? createPortal(
          <div className="st-tip" style={{ left: tip.x + 14, top: tip.y + 12 }}>
            {tip.content}
          </div>,
          document.body
        )
      : null,
  };
}
