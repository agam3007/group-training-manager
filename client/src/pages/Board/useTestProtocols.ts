import { useEffect, useState } from "react";
import type { TestProtocol } from "@/shared/types";
import { getProtocols, TESTS_CHANGED } from "@/api/tests";

/** The test protocols of the library, reloaded whenever one is saved. */
export function useTestProtocols() {
  const [protocols, setProtocols] = useState<TestProtocol[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      getProtocols()
        .then((p) => alive && (setProtocols(p), setFailed(false)))
        .catch(() => alive && setFailed(true));
    load();
    window.addEventListener(TESTS_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(TESTS_CHANGED, load);
    };
  }, []);
  return { protocols, failed };
}
