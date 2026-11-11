/** Translate a known group value (sport / level), falling back to the raw text for free-form ones. */
export function groupLabel(t: (key: string) => string, prefix: "group.level" | "group.sport", value: string): string {
  const key = `${prefix}.${value}`;
  const text = t(key);
  return text === key ? value : text;
}
