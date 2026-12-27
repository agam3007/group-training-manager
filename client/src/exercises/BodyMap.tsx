import { useEffect, useRef } from "react";
import { useLang } from "@/i18n/LanguageContext";
import { BACK, BACK_VIEWBOX, FRONT, FRONT_VIEWBOX, PASSIVE_REGIONS, type Region } from "./bodyMapData";

interface Props {
  /** the color of each muscle region (undefined = the empty color) */
  fill: (r: Region) => string | undefined;
  /** regions to outline (the hovered exercise); the rest is dimmed */
  focus?: Set<Region> | null;
  /** regions to flash once; flashes again whenever `pulseKey` changes */
  pulse?: Set<Region> | null;
  pulseKey?: number;
  onHover?: (r: Region | null, e?: React.MouseEvent) => void;
  onPick?: (r: Region) => void;
  /** pixel height of each figure */
  height?: number;
}

/** The body from the front and the back, one polygon group per muscle region. */
export default function BodyMap({ fill, focus, pulse, pulseKey, onHover, onPick, height = 250 }: Props) {
  const { t } = useLang();
  const ref = useRef<HTMLDivElement>(null);

  // restart the flash animation on the regions of the exercise just added
  useEffect(() => {
    if (!pulse?.size || !ref.current) return;
    const polys = [...ref.current.querySelectorAll<SVGPolygonElement>("polygon[data-r]")].filter((p) => pulse.has(p.dataset.r as Region));
    polys.forEach((p) => p.classList.remove("st-pulse"));
    void ref.current.getBoundingClientRect();
    polys.forEach((p) => p.classList.add("st-pulse"));
    const id = setTimeout(() => polys.forEach((p) => p.classList.remove("st-pulse")), 1500);
    return () => clearTimeout(id);
  }, [pulse, pulseKey]);

  const figure = (data: [Region, string[]][], viewBox: string, caption: string) => (
    <figure>
      <svg viewBox={viewBox} style={{ height }} role="img" aria-label={caption}>
        {data.map(([r, polys]) => {
          const passive = PASSIVE_REGIONS.includes(r);
          const cls = passive ? "st-passive" : focus ? (focus.has(r) ? "st-hit" : "st-dim") : "";
          return polys.map((pts, i) => (
            <polygon
              key={`${r}-${i}`}
              data-r={r}
              points={pts}
              className={cls}
              style={passive ? undefined : { fill: fill(r) }}
              onMouseMove={passive ? undefined : (e) => onHover?.(r, e)}
              onMouseLeave={passive ? undefined : () => onHover?.(null)}
              onClick={passive || !onPick ? undefined : () => onPick(r)}
            />
          ));
        })}
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );

  return (
    <div className={`st-map${onPick ? " pickable" : ""}`} ref={ref}>
      {figure(FRONT, FRONT_VIEWBOX, t("gx.front"))}
      {figure(BACK, BACK_VIEWBOX, t("gx.back"))}
    </div>
  );
}
