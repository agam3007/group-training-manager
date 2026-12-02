import { useEffect, useRef, useState } from "react";

interface Props {
  /** the items, one per line */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

/**
 * A numbered list typed item by item: Enter adds the next item, Backspace on an empty item removes it,
 * pasting several lines makes several items. Stored as plain text, one item per line.
 */
export default function ListField({ value, onChange, placeholder }: Props) {
  const items = value ? value.split("\n") : [""];
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focusAt, setFocusAt] = useState<number | null>(null);

  useEffect(() => {
    if (focusAt === null) return;
    refs.current[focusAt]?.focus();
    setFocusAt(null);
  }, [focusAt]);

  const commit = (next: string[]) => onChange(next.join("\n"));

  return (
    <ol className="tp-list">
      {items.map((item, i) => (
        <li key={i}>
          <span className="tp-list-num">{i + 1}.</span>
          <input
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="tp-input"
            value={item}
            placeholder={i === 0 ? placeholder : ""}
            onChange={(e) => commit(items.map((x, j) => (j === i ? e.target.value : x)))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit([...items.slice(0, i + 1), "", ...items.slice(i + 1)]);
                setFocusAt(i + 1);
              } else if (e.key === "Backspace" && item === "" && items.length > 1) {
                e.preventDefault();
                commit(items.filter((_, j) => j !== i));
                setFocusAt(Math.max(0, i - 1));
              } else if (e.key === "ArrowDown" && i < items.length - 1) {
                setFocusAt(i + 1);
              } else if (e.key === "ArrowUp" && i > 0) {
                setFocusAt(i - 1);
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (!text.includes("\n")) return;
              e.preventDefault();
              const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").trim()).filter(Boolean);
              commit([...items.slice(0, i), ...(item ? [item] : []), ...lines, ...items.slice(i + 1)]);
              setFocusAt(i + lines.length - (item ? 0 : 1));
            }}
          />
        </li>
      ))}
    </ol>
  );
}
