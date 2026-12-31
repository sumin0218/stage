import Link from "next/link";
import type { ReactNode } from "react";
import type { Me } from "../../../lib/api";
import { daysUntil, frameTime } from "../../../lib/datetime";
import { Icon } from "../../ui/icons";
import { Face, StudioHead } from "../../ui/studio-head";
import type { ShowContext } from "./load";
import "./show.css";

export type ShowTab = "overview" | "page" | "people" | "booking";

const tabs: { tab: ShowTab; label: string; path: string }[] = [
  { tab: "overview", label: "개요", path: "" },
  { tab: "page", label: "공연 페이지", path: "/show-page" },
  { tab: "people", label: "참여자", path: "/participants" },
  { tab: "booking", label: "예매·입장", path: "/booking" },
];

// The state in the show band: 공개 준비 중 and 공개 준비 완료 as yellow tape, 공개 중 · D-12 with a green
// lamp, 종료 in gray (screens.md, 공연 관리 틀).
function Lamp({ context, ready }: { context: ShowContext; ready?: boolean }) {
  const { show, ended } = context;
  if (ended) return <span className="s-lamp" data-s="end"><i aria-hidden="true" />종료</span>;
  if (show.status === "DRAFT") {
    return <span className="s-lamp" data-s="prep">{ready ? "공개 준비 완료" : "공개 준비 중"}</span>;
  }
  const days = show.startsAt ? daysUntil(show.startsAt) : undefined;
  const when = days === undefined || days < 0 ? "" : days === 0 ? " · 오늘" : ` · D-${days}`;
  return <span className="s-lamp" data-s="pub"><i aria-hidden="true" />공개 중{when}</span>;
}

// The page head: back and the title. On a phone the account picture sits at the right.
export function LocalHead({ title, back, me }: { title: string; back: string; me: Me | undefined }) {
  return (
    <div className="s-local">
      <Link href={back} className="s-local-back" aria-label="뒤로"><Icon name="back" size={20} /></Link>
      <h1>{title}</h1>
      <Face me={me} className="s-face s-local-face" />
    </div>
  );
}

// The frame of every page of one show (D53): the PC head, the page head, the show band and the four
// tabs. The booking tab is left out of a show without tickets (D19).
export function ShowFrame({ context, tab, title = "공연 관리", back = "/", ready, children }: {
  context: ShowContext;
  tab: ShowTab;
  title?: string;
  back?: string;
  ready?: boolean;
  children: ReactNode;
}) {
  const { show, club, me, href, free } = context;
  const where = [show.startsAt && frameTime(show.startsAt), show.venueName].filter(Boolean).join(" · ");
  return (
    <div className="s-app s-show">
      <StudioHead me={me} clubHref={`/clubs/${encodeURIComponent(show.clubId)}`} />
      <LocalHead title={title} back={back} me={me} />
      <section className="s-band" aria-label="공연">
        <span className="s-band-poster">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
          {show.posterUrl && <img src={show.posterUrl} alt="" />}
        </span>
        <span className="s-band-id">
          <small>{club?.name ?? ""}</small>
          <b>{show.name}</b>
          <span>{where || "일시와 공연장을 정하지 않았습니다"}</span>
        </span>
        <Lamp context={context} ready={ready} />
      </section>
      <nav className="s-tabs" aria-label="공연 관리">
        {tabs.filter((item) => item.tab !== "booking" || free).map((item) => (
          <Link key={item.tab} href={`${href}${item.path}`} aria-current={item.tab === tab ? "page" : undefined}>
            {item.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

// What a show page draws when the API refuses the show: no role in it, or a failure.
export function ShowRefused({ forbidden, me }: { forbidden: boolean; me: Me | undefined }) {
  return (
    <div className="s-app s-show">
      <StudioHead me={me} />
      <LocalHead title="공연 관리" back="/" me={me} />
      <div className="s-body">
        <p className="s-notice-box">
          {forbidden
            ? "이 공연의 공연 참여자와 동아리 임원진만 볼 수 있습니다. 임원진에게 공연 역할을 받아 주세요."
            : "지금은 공연을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요."}
        </p>
      </div>
    </div>
  );
}
