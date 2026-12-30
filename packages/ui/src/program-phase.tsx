"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type ProgramPhase = "SCHEDULED" | "IN_PROGRESS" | "ENDED";
const phaseLabels: Record<ProgramPhase, string> = {
  SCHEDULED: "공연 예정",
  IN_PROGRESS: "공연 진행 중",
  ENDED: "공연 종료",
};
const PhaseContext = createContext<ProgramPhase | null>(null);

export function ProgramPhaseProvider({
  phase, startsAt, endsAt, renderedAt, children,
}: {
  phase: ProgramPhase | null;
  startsAt: string | null;
  endsAt: string | null;
  // When the server drew the page, in epoch milliseconds. `phase` was worked out on the server's
  // clock, so the boundaries are timed on that clock too, whatever the device clock says.
  renderedAt: number;
  children: ReactNode;
}) {
  const [current, setCurrent] = useState(phase);

  useEffect(() => {
    if (!phase || phase === "ENDED") return;
    const start = startsAt ? Date.parse(startsAt) : Infinity;
    const end = endsAt ? Date.parse(endsAt) : Infinity;
    // The device clock may be set wrong. Measured on mount, this gap holds that error plus the
    // moments between drawing and showing the page, so a change can come that much late but never
    // before the server's clock reaches the boundary.
    const skew = renderedAt - Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function update() {
      clearTimeout(timer);
      const now = Date.now() + skew;
      const next = now >= end ? "ENDED" : now >= start ? "IN_PROGRESS" : phase;
      setCurrent(next);
      const boundary = next === "SCHEDULED" ? start : next === "IN_PROGRESS" ? end : Infinity;
      if (Number.isFinite(boundary)) {
        timer = setTimeout(update, Math.max(1, Math.min(boundary - now, 2_147_483_647)));
      }
    }

    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [phase, startsAt, endsAt, renderedAt]);

  return <PhaseContext.Provider value={current}>{children}</PhaseContext.Provider>;
}

export function ProgramPhaseBadge() {
  const phase = useContext(PhaseContext);
  if (!phase) return null;
  return <span className="program-phase" data-phase={phase} role="status">{phaseLabels[phase]}</span>;
}

export function ProgramBooking({ children }: { children: ReactNode }) {
  const phase = useContext(PhaseContext);
  return <p className="program-booking">{phase === "ENDED" ? "공연 종료" : children}</p>;
}
