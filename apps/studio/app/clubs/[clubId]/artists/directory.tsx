"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import type { StudioArtist } from "../../../../lib/api";
import { artistHref, readArtistQuery, type ArtistQuery } from "./location";

const pageSize = 10;

export function Arrow({ back = false }: { back?: boolean }) {
  return <svg aria-hidden="true" width={back ? 20 : 16} height={back ? 20 : 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round"><path d={back ? "M14 4l-8 8 8 8" : "M9 5l7 7-7 7"} /></svg>;
}

const studioIconPaths = {
  search: "M21 21l-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  shows: "M12 16V3m0 0H8m4 0h4M7 13a5 5 0 0 0 10 0m-5 5v3m-4 0h8",
  club: "M16 21v-2a7 7 0 0 0-14 0v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm9 14v-2c0-3.2-2-5.7-5-6M16 3a4 4 0 0 1 0 8",
  bell: "M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
};

export function StudioIcon({ name }: { name: keyof typeof studioIconPaths }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={studioIconPaths[name]} /></svg>;
}

export function StudioQuickFind({ links }: { links: { href: string; label: string }[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const matches = links.filter(({ label }) => label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, 6);
  return <form className="artist-shell-search" role="search" onSubmit={(event) => { event.preventDefault(); setOpen(true); }}>
    <input aria-label="스튜디오 검색" placeholder="내 공연, 동아리, 운영 메뉴 검색" value={query}
      onChange={(event) => { setQuery(event.target.value); setOpen(Boolean(event.target.value.trim())); }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }} />
    <button aria-label="검색" type="submit"><StudioIcon name="search" /></button>
    {open && <div className="artist-shell-results">
      {matches.length ? matches.map(({ href, label }) => <Link key={href} href={href} onClick={() => setOpen(false)}>{label}</Link>)
        : <p role="status">검색 결과가 없어요.</p>}
    </div>}
  </form>;
}

export function Directory({ artists, path, clubName, canEdit }: {
  artists: StudioArtist[]; path: string; clubName: string; canEdit: boolean;
}) {
  const params = useSearchParams();
  const query = readArtistQuery(Object.fromEntries(params));
  const needle = query.q?.trim().toLocaleLowerCase() ?? "";
  const results = artists.filter(({ name, account }) => (
    (!query.filter || query.filter === (account ? "linked" : "guest")) &&
    [name, account?.name].some((label) => label?.toLocaleLowerCase().includes(needle))
  ));
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Number(query.page) || 1));
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, results.length);

  function updateQuery(patch: ArtistQuery, push = false) {
    // History updates synchronously while the App Router schedules the rerender.
    const current = readArtistQuery(Object.fromEntries(new URLSearchParams(window.location.search)));
    const href = artistHref(path, { ...current, ...patch });
    if (push) window.history.pushState(null, "", href);
    else window.history.replaceState(null, "", href);
  }

  function changePage(next: number) {
    updateQuery({ page: String(next) }, true);
    const title = document.getElementById("artistListTitle");
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: "start" });
  }

  return (
    <section className="artist-directory" aria-labelledby="artistListTitle">
      <div className="artist-toolbar">
        <span>{clubName}</span>
        {canEdit && <Link className="artist-primary" href={artistHref(`${path}/new`, query)}>아티스트 등록</Link>}
      </div>
      <h2 id="artistListTitle" tabIndex={-1}>아티스트 목록 <small>{artists.length}개</small></h2>
      <div className="artist-filters">
        <input type="search" aria-label="아티스트 이름 검색" placeholder="활동명·팀명·본명 검색" maxLength={100}
          value={query.q ?? ""} onChange={(event) => updateQuery({ q: event.target.value, page: undefined })} />
        <select aria-label="계정 연결 필터" value={query.filter ?? ""}
          onChange={(event) => updateQuery({ filter: event.target.value, page: undefined })}>
          <option value="">전체</option><option value="linked">계정 연결</option><option value="guest">외부 게스트</option>
        </select>
      </div>
      <p role="status" className="artist-range">{results.length ? `총 ${results.length}개 중 ${start + 1}–${end}번째` : "검색 결과 0개"}</p>
      {results.length ? (
        <ul className="artist-grid">
          {results.slice(start, end).map(({ artistId, name, account }) => (
            <li key={artistId}>
              <Link className="artist-row" href={artistHref(`${path}/${encodeURIComponent(artistId)}`, { ...query, page: String(page) })}>
                <span>{name}<small>{account?.name ?? "외부 게스트"}</small></span><Arrow />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p>{artists.length ? "조건에 맞는 아티스트가 없어요." : "등록된 아티스트가 없어요."}</p>}
      {pageCount > 1 && (
        <div role="group" aria-label="아티스트 목록 페이지" className="artist-pager">
          <button type="button" disabled={page === 1} onClick={() => changePage(page - 1)}>이전</button>
          <span>{page} / {pageCount} 페이지</span>
          <button type="button" disabled={page === pageCount} onClick={() => changePage(page + 1)}>다음</button>
        </div>
      )}
    </section>
  );
}
