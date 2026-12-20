import { useEffect, useState } from "react";

/**
 * Standalone mode keeps session state on the current device only.
 * This hook intentionally does not claim server-side device/session management.
 */
export function useSessionTracking() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return { ready, mode: "device-local" as const };
}
