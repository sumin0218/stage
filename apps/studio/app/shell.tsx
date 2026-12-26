import Link from "next/link";
import type { ReactNode } from "react";

// The frame of every studio page after the cover: the STAGE STUDIO bar and the page column.
export function Shell({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <main data-studio="true" className="shell">
      <header>
        <Link href="/" className="brand" aria-label="STAGE STUDIO 홈"><strong>STAGE</strong></Link>
        {actions ?? <span>STUDIO</span>}
      </header>
      <div className="page">{children}</div>
    </main>
  );
}
