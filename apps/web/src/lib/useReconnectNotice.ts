import { useEffect, useRef, useState } from "react";
import { haptic } from "./haptics.js";
import { RECONNECT_NOTICE_MS, reconnected } from "./reconnect.js";

export function useReconnectNotice(offline: boolean): boolean {
  const [visible, setVisible] = useState(false);
  const previous = useRef(offline);

  useEffect(() => {
    const restored = reconnected(previous.current, offline);
    previous.current = offline;
    if (!restored) {
      if (offline) setVisible(false);
      return;
    }
    setVisible(true);
    haptic("success");
    const timer = window.setTimeout(() => setVisible(false), RECONNECT_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [offline]);

  return visible;
}
