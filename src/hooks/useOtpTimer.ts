import { useCallback, useEffect, useState } from 'react';

export function formatOtpTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function useOtpTimer() {
  const [expiryEndAt, setExpiryEndAt] = useState(0);
  const [resendEndAt, setResendEndAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const active = expiryEndAt > now || resendEndAt > now;

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  const start = useCallback((expiresInSec = 300, cooldownSec = 60) => {
    const t = Date.now();
    setNow(t);
    setExpiryEndAt(t + Math.max(0, expiresInSec) * 1000);
    setResendEndAt(t + Math.max(0, cooldownSec) * 1000);
  }, []);

  const reset = useCallback(() => {
    setExpiryEndAt(0);
    setResendEndAt(0);
  }, []);

  const expiryLeftSec = expiryEndAt > now ? Math.ceil((expiryEndAt - now) / 1000) : 0;
  const resendLeftSec = resendEndAt > now ? Math.ceil((resendEndAt - now) / 1000) : 0;

  return { expiryLeftSec, resendLeftSec, start, reset };
}
