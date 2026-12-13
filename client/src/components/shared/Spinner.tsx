import "./Spinner.css";

/** A turning ring with an optional label: the one loading indicator for pages, lists and dialogs. */
export function Spinner({ label, inline, size = 28 }: { label?: string; inline?: boolean; size?: number }) {
  return (
    <div className={`sp-spinner${inline ? " inline" : ""}`} role="status" aria-live="polite">
      <span className="sp-ring" style={{ width: size, height: size, borderWidth: Math.max(2, Math.round(size / 9)) }} aria-hidden="true" />
      {label && <span className="sp-label">{label}</span>}
    </div>
  );
}
