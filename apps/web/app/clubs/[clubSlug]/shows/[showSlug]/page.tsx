import type { Schemas } from "@stage/api-client";
import { Brand, ShowPageView } from "@stage/ui";
import Link from "next/link";
import { ProgramTools } from "../../../../program-tools";
import { notFound } from "next/navigation";

const koreanTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric",
  weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function formatProgramTime(instant: string) {
  const parts = Object.fromEntries(koreanTime.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${parts.year}년 ${parts.month}월 ${parts.day}일 (${parts.weekday}) ${parts.hour}:${parts.minute}`;
}

export default async function PublicProgram({ params }: { params: Promise<{ clubSlug: string; showSlug: string }> }) {
  const { clubSlug, showSlug } = await params;
  // The same rule as Slug in openapi.yaml, so an address the API would refuse is a missing show.
  const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  if (![clubSlug, showSlug].every((value) => value.length <= 60 && slug.test(value))) notFound();
  const url = new URL(
    `/public/clubs/${clubSlug}/shows/${showSlug}`,
    process.env.STAGE_API_URL ?? "http://127.0.0.1:8080",
  );
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error("공연 정보를 불러올 수 없어요.");
  const page: Schemas["ShowPage"] = await response.json();
  return (
    <main className="program-shell">
      <header><div className="program-top"><Link href="/" aria-label="STAGE LIVE 홈"><Brand app="live" /></Link>
        <input className="program-search" type="search" disabled aria-label="공연 검색 준비 중" placeholder="공연, 학교, 동아리, 아티스트 검색" />
        <div className="program-menu" aria-label="관객 메뉴">
          {["탐색", "관심", "내 티켓", "마이", "로그인"].map(label => <button key={label} type="button" disabled>{label}</button>)}
        </div><div className="program-mobile-tools"><ProgramTools /></div></div>
        <nav aria-label="팸플릿 목차">
          {page.performers.length > 0 && <a href="#show-page-performers">라인업</a>}
          {page.description && <a href="#show-page-description">공연 소개</a>}
          {page.photoUrls.length > 0 && <a href="#show-page-photos">공연 대표 사진</a>}
          {page.startsAt && <a href="#program-schedule">공연 일정</a>}
          {page.venueGuide && <a href="#program-directions">오시는 길</a>}
          {page.notice && <a href="#show-page-notice">유의사항</a>}
        </nav>
      </header>
      <ShowPageView page={page} tools={<ProgramTools />} formatTime={formatProgramTime} />
    </main>
  );
}
