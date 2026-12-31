"use client";

import { useState, type ReactNode } from "react";

// QR 검표 시작 while scanning (S143) is not open: drawn muted, and pressing it says why.
export function LockedScan({ reason, children }: { reason: string; children: ReactNode }) {
  const [said, setSaid] = useState(false);
  return (
    <>
      <button type="button" className="s-scan" aria-disabled="true" onClick={() => setSaid(true)}>{children}</button>
      {said && <p role="status" className="s-hint">QR 검표: {reason}</p>}
    </>
  );
}
