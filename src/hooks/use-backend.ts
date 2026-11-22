import { useState, useEffect } from "react";
import { checkBackendHealth } from "@/lib/parktalk/api";

export function useBackendStatus() {
  const [isOnline, setIsOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const ok = await checkBackendHealth();
      if (active) setIsOnline(ok);
    };

    check();
    const interval = setInterval(check, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  return isOnline;
}
