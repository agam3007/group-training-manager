import { useCallback, useState } from "react";
import type { Muscle } from "@/shared/types";

/**
 * What the exercise table and the muscle map share: the hovered exercise's muscles (outlined on the map), the muscles
 * of the exercise just added (they flash), and a request from the map to open the exercise picker on a muscle.
 */
export function useStrengthUi() {
  const [focus, setFocus] = useState<Muscle[] | null>(null);
  const [pulse, setPulse] = useState<{ muscles: Muscle[]; key: number } | null>(null);
  const [pick, setPick] = useState<{ muscle: Muscle | null; key: number } | null>(null);
  const flash = useCallback((muscles: Muscle[]) => setPulse((p) => ({ muscles, key: (p?.key ?? 0) + 1 })), []);
  const requestPick = useCallback((muscle: Muscle | null) => setPick((p) => ({ muscle, key: (p?.key ?? 0) + 1 })), []);
  return { focus, setFocus, pulse, flash, pick, requestPick };
}

export type StrengthUi = ReturnType<typeof useStrengthUi>;
