import type { Schemas } from "@stage/api-client";
import { Brand, ShowPageView } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";

const koreanTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric",
  weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export default async function PublicProgram({ params }: { params: Promise<{ clubSlug: string; showSlug: string }> }) {
  const { clubSlug, showSlug } = await params;
  const slug = /^[a-z0-9-]{1,60}$/;
  if (!slug.test(clubSlug) || !slug.test(showSlug)) notFound();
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
      <header><Link href="/" aria-label="STAGE LIVE 홈"><Brand app="live" /></Link>
        <nav aria-label="팸플릿 목차">
          {page.performers.length > 0 && <a href="#show-page-performers">라인업</a>}
          {page.description && <a href="#show-page-description">공연 소개</a>}
          <a href="#program-facts">공연 정보</a>
          {page.notice && <a href="#show-page-notice">유의사항</a>}
        </nav>
      </header>
      <ShowPageView page={page} formatTime={(instant) => koreanTime.format(new Date(instant))} />
    </main>
  );
}
