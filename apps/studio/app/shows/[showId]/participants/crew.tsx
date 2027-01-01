"use client";

import Link from "next/link";
import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import type { ClubRole } from "../../../../lib/api";
import type { FormState } from "../../../../lib/messages";
import { Icon } from "../../../ui/icons";
import { addStaff, changeLead, registerArtist, removeStaff, setLineup } from "./actions";

export interface CrewPerson {
  accountId: string;
  name: string;
  role: ClubRole;
}

export interface PoolArtist {
  artistId: string;
  name: string;
  // The real name of the linked member; null for an artist outside the club (D12).
  real: string | null;
  href: string;
}

interface LineArtist {
  artistId: string;
  name: string;
  sub: string;
}

type Filter = "" | "lineup" | "linked" | "guest";
type Where = "lineup" | "artists" | "staff";

const pageSize = 10;
const initial = (name: string) => [...name][0] ?? "";
const lineSub = (artist: PoolArtist) => (artist.real ? `${artist.real} 계정 · 아티스트 역할` : "외부 아티스트");

function Avatar({ name }: { name: string }) {
  return <span className="s-av" aria-hidden="true">{initial(name)}</span>;
}

function Result({ state }: { state: FormState }) {
  if (state.error) return <p className="s-hint" data-tone="error" role="alert">{state.error}</p>;
  if (state.done) return <p className="s-hint" data-tone="done" role="status">{state.done}</p>;
  return null;
}

// The chips at the top move to a part of this long page, smoothly unless motion is reduced.
function jump(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  history.replaceState(null, "", `#${id}`);
}

export function Crew({
  showId, clubId, clubName, manage, president, lineup, pool, unlinked, lead, leadCandidates, officers, staff, scouts, readNote,
}: {
  showId: string;
  clubId: string;
  clubName: string;
  manage: boolean;
  president: boolean;
  lineup: LineArtist[];
  pool: PoolArtist[];
  unlinked: CrewPerson[];
  lead: { accountId: string; name: string } | undefined;
  leadCandidates: CrewPerson[];
  officers: CrewPerson[];
  staff: CrewPerson[] | undefined;
  scouts: CrewPerson[];
  readNote: string | undefined;
}) {
  const [, startTransition] = useTransition();
  const [notice, setNotice] = useState<{ where: Where; text: string }>();
  // 넣기 and 빼기 show at once; the page drawn again after the action replaces the guess.
  const [inLineup, toggle] = useOptimistic(
    new Set(lineup.map((artist) => artist.artistId)),
    (current: Set<string>, change: { artistId: string; on: boolean }) => {
      const next = new Set(current);
      if (change.on) next.add(change.artistId);
      else next.delete(change.artistId);
      return next;
    },
  );
  const shownLineup: LineArtist[] = [
    ...lineup.filter((artist) => inLineup.has(artist.artistId)),
    ...pool.filter((artist) => inLineup.has(artist.artistId) && !lineup.some((row) => row.artistId === artist.artistId))
      .map((artist) => ({ artistId: artist.artistId, name: artist.name, sub: lineSub(artist) })),
  ];

  const change = (artistId: string, on: boolean, where: Where) => {
    setNotice(undefined);
    startTransition(async () => {
      toggle({ artistId, on });
      const result = await setLineup(showId, artistId, on);
      if (result.error) setNotice({ where, text: result.error });
    });
  };
  const noticeAt = (where: Where) =>
    notice?.where === where ? <p className="s-hint" data-tone="error" role="alert">{notice.text}</p> : null;

  return (
    <div className="s-crew-body">
      <div className="s-crew">
        <section className="s-crew-top">
          <div className="s-jump" role="group" aria-label="이 화면의 구역">
            <a href="#lineup" onClick={(event) => jump(event, "lineup")}>라인업 <b>{shownLineup.length}</b></a>
            <a href="#artists" onClick={(event) => jump(event, "artists")}>아티스트 찾기</a>
            {manage && <a href="#register" onClick={(event) => jump(event, "register")}>새로 등록</a>}
            <a href="#staff" onClick={(event) => jump(event, "staff")}>대표·스태프</a>
          </div>
          {readNote && <p className="s-hint">{readNote}</p>}
        </section>

        <section className="s-crew-sec" id="lineup">
          <div className="s-sec-head">
            <h2>라인업 <small>{shownLineup.length}</small></h2>
            <p>라인업에 넣은 부원은 이 공연의 아티스트 역할을 받습니다. 이름 가나다 순으로 보입니다.</p>
          </div>
          {shownLineup.length ? (
            <div className="s-line-list">
              {shownLineup.map((artist) => (
                <div className="s-line-row" key={artist.artistId}>
                  <Avatar name={artist.name} />
                  <span className="s-who"><b>{artist.name}</b><small>{artist.sub}</small></span>
                  {manage && (
                    <button type="button" className="s-pull" aria-label={`${artist.name} 라인업에서 빼기`} onClick={() => change(artist.artistId, false, "lineup")}>
                      빼기
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="s-empty">아직 비어 있습니다. 아래 아티스트 찾기에서 넣어 주세요.</p>
          )}
          {noticeAt("lineup")}
        </section>

        <Pool clubName={clubName} pool={pool} inLineup={inLineup} manage={manage} onToggle={(id, on) => change(id, on, "artists")} notice={noticeAt("artists")} />

        {manage && (
          <section className="s-crew-sec" id="register">
            <div className="s-sec-head">
              <h2>새로 등록</h2>
              <p>등록한 아티스트는 {clubName}의 다른 공연에서도 고를 수 있습니다.</p>
            </div>
            <div className="s-reg-grid">
              <MemberCard showId={showId} clubId={clubId} members={unlinked} />
              <GuestCard showId={showId} clubId={clubId} />
            </div>
          </section>
        )}

        <Roles
          showId={showId}
          manage={manage}
          president={president}
          lead={lead}
          leadCandidates={leadCandidates}
          officers={officers}
          staff={staff}
          scouts={scouts}
        />
      </div>
    </div>
  );
}

// 아티스트 찾기: every artist of the club, searched by stage name or real name, ten more at a time.
function Pool({ clubName, pool, inLineup, manage, onToggle, notice }: {
  clubName: string;
  pool: PoolArtist[];
  inLineup: Set<string>;
  manage: boolean;
  onToggle: (artistId: string, on: boolean) => void;
  notice: ReactNode;
}) {
  // The artists in the lineup when the page opened come first, as in the mockup. The order stays while
  // artists go in and out, so a row never moves away under the pointer.
  const [first] = useState(() => new Set([...inLineup]));
  const ordered = [...pool.filter((artist) => first.has(artist.artistId)), ...pool.filter((artist) => !first.has(artist.artistId))];
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const [pages, setPages] = useState(1);
  const list = useRef<HTMLDivElement>(null);
  const focusFrom = useRef<number | undefined>(undefined);
  const words = query.trim().toLocaleLowerCase();
  const hits = ordered.filter((artist) => {
    if (filter === "guest" && artist.real) return false;
    if (filter === "linked" && !artist.real) return false;
    if (filter === "lineup" && !inLineup.has(artist.artistId)) return false;
    return !words || [artist.name, artist.real ?? ""].some((text) => text.toLocaleLowerCase().includes(words));
  });
  const shown = Math.min(hits.length, pages * pageSize);
  const left = hits.length - shown;

  // After 더 보기 the first new row takes the focus, so a keyboard keeps its place.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === undefined) return;
    focusFrom.current = undefined;
    list.current?.children[from]?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
  }, [pages]);

  return (
    <section className="s-crew-sec" id="artists">
      <div className="s-sec-head">
        <h2>아티스트 찾기 <small>{clubName} 아티스트 {pool.length}</small></h2>
        <p>{manage ? "넣기를 누르면 라인업에 들어갑니다. 이름을 누르면 프로필을 고칩니다." : "이름을 누르면 프로필을 봅니다."}</p>
      </div>
      <div className="s-filters">
        <input
          type="search"
          aria-label="아티스트 이름 검색"
          placeholder="활동명·팀명·본명 검색"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setPages(1); }}
        />
        <select aria-label="아티스트 필터" value={filter} onChange={(event) => { setFilter(event.target.value as Filter); setPages(1); }}>
          <option value="">전체</option>
          <option value="lineup">라인업에 있음</option>
          <option value="linked">계정 연결</option>
          <option value="guest">외부 아티스트</option>
        </select>
      </div>
      <p className="s-range" role="status">{hits.length ? `총 ${hits.length}개` : "조건에 맞는 아티스트가 없습니다."}</p>
      {shown > 0 && (
        <div className="s-pool-list" ref={list}>
          {hits.slice(0, shown).map((artist) => {
            const on = inLineup.has(artist.artistId);
            return (
              <div className="s-pool-row" key={artist.artistId}>
                <Link className="s-pool-name" href={artist.href}>
                  <b>{artist.name}</b>
                  <small>{artist.real ?? "외부 아티스트"}</small>
                </Link>
                {manage && (
                  <button
                    type="button"
                    className="s-toggle"
                    aria-pressed={on}
                    aria-label={`${artist.name} ${on ? "라인업에서 빼기" : "라인업에 넣기"}`}
                    onClick={() => onToggle(artist.artistId, !on)}
                  >
                    <Icon name={on ? "tick" : "plus"} size={15} stroke={1.9} />
                    {on ? "라인업" : "넣기"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {left > 0 && (
        <button type="button" className="s-more" onClick={() => { focusFrom.current = shown; setPages(pages + 1); }}>
          {Math.min(pageSize, left)}개 더 보기<small>{shown} / {hits.length}</small>
        </button>
      )}
      {notice}
      {manage && (
        <a className="s-missing" href="#register" onClick={(event) => jump(event, "register")}>
          찾는 아티스트가 없습니까? 새로 등록하기<Icon name="down" size={16} stroke={1.9} />
        </a>
      )}
    </section>
  );
}

function LineupCheck() {
  return (
    <label className="s-check">
      <input type="checkbox" name="lineup" defaultChecked />이 공연 라인업에도 넣기
    </label>
  );
}

// 부원을 아티스트로: a member without an artist profile gets one linked to the account (R41).
function MemberCard({ showId, clubId, members }: { showId: string; clubId: string; members: CrewPerson[] }) {
  const [state, action, pending] = useActionState(registerArtist.bind(null, showId, clubId, "member"), {});
  const [pick, setPick] = useState(members[0]?.accountId ?? "");
  const current = members.find((member) => member.accountId === pick) ?? members[0];
  return (
    <form className="s-reg-card" action={action}>
      <h3>부원을 아티스트로</h3>
      <p>부원 계정에 연결됩니다. 사진과 소개, 공개 동의는 그 부원이 직접 관리합니다.</p>
      {current ? (
        <>
          <label>
            동아리 부원
            <select name="accountId" value={current.accountId} onChange={(event) => setPick(event.target.value)} aria-invalid={state.fields?.accountId ? true : undefined}>
              {members.map((member) => <option key={member.accountId} value={member.accountId}>{member.name}</option>)}
            </select>
          </label>
          <input type="hidden" name="memberName" value={current.name} />
          <LineupCheck />
          <button type="submit" className="s-cta" disabled={pending}>{pending ? "등록하는 중…" : "등록"}</button>
        </>
      ) : (
        <p className="s-empty">모든 부원이 이미 아티스트로 등록되어 있습니다.</p>
      )}
      <Result state={state} />
    </form>
  );
}

// 외부 아티스트: a profile without an account (D12), from another school with its name or from outside
// (R59). Choosing 학교 밖 hides the school name and leaves it out of the form, as the mock-up does.
function GuestCard({ showId, clubId }: { showId: string; clubId: string }) {
  const [state, action, pending] = useActionState(registerArtist.bind(null, showId, clubId, "external"), {});
  const [kind, setKind] = useState<"OTHER_SCHOOL" | "EXTERNAL">("OTHER_SCHOOL");
  const outside = kind === "EXTERNAL";
  return (
    <form className="s-reg-card" action={action}>
      <h3>외부 아티스트</h3>
      <p>계정이 없는 다른 대학 소속이나 학교 밖 아티스트입니다. 사진과 소개는 임원진이 관리합니다.</p>
      <label>
        소속
        <select name="guestType" value={kind} onChange={(event) => setKind(event.target.value === "EXTERNAL" ? "EXTERNAL" : "OTHER_SCHOOL")}>
          <option value="OTHER_SCHOOL">다른 대학</option>
          <option value="EXTERNAL">학교 밖</option>
        </select>
      </label>
      <label>
        아티스트 이름
        <input
          name="name"
          required
          maxLength={50}
          defaultValue={state.values?.name ?? ""}
          key={state.done ?? "name"}
          aria-invalid={state.fields?.name ? true : undefined}
        />
      </label>
      <div hidden={outside}>
        <label>
          학교 이름
          <input
            name="schoolName"
            required
            maxLength={50}
            disabled={outside}
            defaultValue={state.values?.schoolName ?? ""}
            key={state.done ?? "schoolName"}
            aria-invalid={state.fields?.schoolName ? true : undefined}
          />
        </label>
      </div>
      <LineupCheck />
      <button type="submit" className="s-cta" disabled={pending}>{pending ? "추가하는 중…" : "추가"}</button>
      <Result state={state} />
    </form>
  );
}

// 공연 대표와 스태프. Officers are staff in every show (R55); members are added one by one. The
// president changes the lead here (S126).
function Roles({ showId, manage, president, lead, leadCandidates, officers, staff, scouts }: {
  showId: string;
  manage: boolean;
  president: boolean;
  lead: { accountId: string; name: string } | undefined;
  leadCandidates: CrewPerson[];
  officers: CrewPerson[];
  staff: CrewPerson[] | undefined;
  scouts: CrewPerson[];
}) {
  const [open, setOpen] = useState(false);
  // The form closes once the lead has changed; the message stays under the lead.
  const [leadState, leadAction, leadPending] = useActionState(async (previous: FormState, form: FormData) => {
    const result = await changeLead(showId, previous, form);
    if (result.done) setOpen(false);
    return result;
  }, {});
  const [addState, addAction, addPending] = useActionState(addStaff.bind(null, showId), {});
  const [removeError, setRemoveError] = useState<string>();
  const [, startTransition] = useTransition();
  const [kept, drop] = useOptimistic(staff ?? [], (current: CrewPerson[], accountId: string) =>
    current.filter((person) => person.accountId !== accountId));

  const remove = (accountId: string) => {
    setRemoveError(undefined);
    startTransition(async () => {
      drop(accountId);
      const result = await removeStaff(showId, accountId);
      if (result.error) setRemoveError(result.error);
    });
  };

  return (
    <section className="s-crew-sec" id="staff">
      <div className="s-sec-head">
        <h2>공연 대표와 스태프</h2>
        <p>스태프는 공연 당일 검표, 현장 발급, 수동 입장을 맡습니다.</p>
      </div>
      <div className="s-role-box">
        {lead && <div className="s-role-row">
          <span className="s-role-tag">공연 대표</span>
          <span className="s-who"><b>{lead.name}</b></span>
          {president && leadCandidates.length > 0 && (
            <button type="button" className="s-pull" aria-expanded={open} aria-controls="lead-change" onClick={() => setOpen(!open)}>
              {open ? "닫기" : "대표 변경"}
            </button>
          )}
        </div>}
        {open && (
          <form className="s-lead-form" id="lead-change" action={leadAction}>
            <label>
              새 대표
              <select name="accountId" defaultValue={leadCandidates[0]?.accountId}>
                {leadCandidates.map((person) => <option key={person.accountId} value={person.accountId}>{person.name}</option>)}
              </select>
            </label>
            <p className="s-attention">변경 후 기존 대표의 공연 권한이 달라집니다.</p>
            <button type="submit" className="s-btn" disabled={leadPending}>{leadPending ? "바꾸는 중…" : "변경 확정"}</button>
          </form>
        )}
        <Result state={leadState} />

        <h3 className="s-role-sub">임원진 <small>{officers.length}</small><span className="s-auto">자동으로 스태프</span></h3>
        <p className="s-auto-note">동아리 임원진은 모든 공연의 스태프입니다. 동아리 홈에서 임원진을 바꾸면 여기에도 바로 반영됩니다.</p>
        <ul className="s-officers">
          {officers.map((person) => (
            <li key={person.accountId}>
              <Avatar name={person.name} />
              <b>{person.name}</b>
              <small>{person.role === "PRESIDENT" ? "대표" : "임원진"}</small>
            </li>
          ))}
        </ul>

        <h3 className="s-role-sub">추가한 부원 {staff && <small>{kept.length}</small>}</h3>
        {!staff ? (
          <p className="s-empty">스태프로 추가한 부원은 임원진이 봅니다.</p>
        ) : kept.length ? (
          kept.map((person) => (
            <div className="s-line-row" key={person.accountId}>
              <Avatar name={person.name} />
              <span className="s-who"><b>{person.name}</b><small>부원 · 스태프</small></span>
              {manage && (
                <button type="button" className="s-pull" aria-label={`${person.name} 스태프 해제`} onClick={() => remove(person.accountId)}>해제</button>
              )}
            </div>
          ))
        ) : (
          <p className="s-empty">아직 추가한 부원이 없습니다.</p>
        )}
        {removeError && <p className="s-hint" data-tone="error" role="alert">{removeError}</p>}
        {manage && (scouts.length ? (
          <form className="s-add-staff" action={addAction}>
            <label>
              부원
              <select name="accountId" aria-invalid={addState.fields?.accountId ? true : undefined}>
                {scouts.map((person) => <option key={person.accountId} value={person.accountId}>{person.name}</option>)}
              </select>
            </label>
            <button type="submit" className="s-btn-gray" disabled={addPending}>{addPending ? "추가하는 중…" : "스태프로 추가"}</button>
          </form>
        ) : (
          <p className="s-empty">추가할 수 있는 부원이 없습니다.</p>
        ))}
        {manage && <Result state={addState} />}
      </div>
    </section>
  );
}
