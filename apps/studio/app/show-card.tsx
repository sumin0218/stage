import Link from "next/link";
import type { Me } from "../lib/api";
import { formatShowTime } from "../lib/datetime";
import { showRoles, showStatuses } from "../lib/labels";

type MyShow = Me["shows"][number];

// A show the account holds a role in, as listed on the studio home and the club page.
export function ShowCards({ shows }: { shows: MyShow[] }) {
  return (
    <ul className="cards">
      {shows.map((show) => (
        <li key={show.showId} className="card">
          <Link href={`/shows/${encodeURIComponent(show.showId)}`} className="card-title">{show.name}</Link>
          <span className="card-meta">
            {showStatuses[show.status]} · {show.startsAt ? formatShowTime(show.startsAt) : "일시 미정"}
          </span>
          <span className="tags">
            {show.roles.map((role) => <span key={role} className="tag">{showRoles[role]}</span>)}
          </span>
        </li>
      ))}
    </ul>
  );
}
