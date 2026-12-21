import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

interface GlobalClockValue {
  now: number;
}

const GlobalClockContext = createContext<GlobalClockValue>({ now: Date.now() });

/**
 * Single app-wide 1-second clock.
 * Guarantees ZERO per-war setInterval timers even with 100,000+ concurrent battles.
 * Every countdown computes remaining time purely from `endTime - now`.
 */
export const GlobalClockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  const value = useMemo(() => ({ now }), [now]);

  return (
    <GlobalClockContext.Provider value={value}>{children}</GlobalClockContext.Provider>
  );
};

export function useGlobalClock(): GlobalClockValue {
  return useContext(GlobalClockContext);
}

/** Pure timestamp-math countdown formatter (`HH:MM:SS`). */
export function formatWarCountdown(endTimeMs: number | null | undefined, nowMs: number): string {
  if (!endTimeMs || !Number.isFinite(endTimeMs)) return '00:00:00';
  const remainingSec = Math.max(0, Math.floor((endTimeMs - nowMs) / 1000));
  if (remainingSec <= 0) return 'Ended';
  const hours = Math.floor(remainingSec / 3600);
  const minutes = Math.floor((remainingSec % 3600) / 60);
  const seconds = remainingSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}`;
}
