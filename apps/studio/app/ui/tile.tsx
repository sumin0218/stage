import Link from "next/link";
import "./tile.css";

// The quiet chevron at the right of a row or a tile (STAGE-All-v6).
export function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// A choice as a tile: a name, a quiet line under it and the chevron at the top right. Two stand side by
// side (S109, S208).
export function Tile({ href, title, note }: { href: string; title: string; note: string }) {
  return (
    <Link href={href} className="s-tile">
      <b>{title}</b>
      <small>{note}</small>
      <Chevron />
    </Link>
  );
}
