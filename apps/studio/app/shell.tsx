import { Brand, ConcertArt, Topbar } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";

// The frame of every studio page after the cover: the black top bar and the page column.
// width picks the column: wide for lists, form for a long form, narrow for sign-in.
export function Shell({ children, actions, width = "wide" }: {
  children: ReactNode;
  actions?: ReactNode;
  width?: "wide" | "form" | "narrow";
}) {
  return (
    <main className="shell">
      <Topbar brand={<Link href="/" className="topbar-brand" aria-label="STAGE STUDIO 홈"><Brand app="studio" /></Link>}>
        {actions}
      </Topbar>
      <div className="workspace">
        {width === "narrow" && <ConcertArt />}
        <div className={width === "wide" ? "page" : `page page-${width}`}>{children}</div>
      </div>
    </main>
  );
}

// Where the page sits, from the studio home down.
export function Crumbs({ items }: { items: { href: string; label: string }[] }) {
  return (
    <nav aria-label="현재 위치">
      <ol className="crumbs">
        {items.map((item) => <li key={item.href}><Link href={item.href}>{item.label}</Link></li>)}
      </ol>
    </nav>
  );
}
