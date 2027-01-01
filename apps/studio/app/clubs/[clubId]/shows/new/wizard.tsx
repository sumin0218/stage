"use client";

import { clubGenreNames, type ClubGenre } from "@stage/ui";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type InputHTMLAttributes,
} from "react";
import { Labeled, Notice } from "../../../../ui/form";
import { saveDraft, type Draft, type Step } from "./actions";

export interface Host {
  clubId: string;
  name: string;
  genre: ClubGenre;
}

const stepNames = ["기본 정보", "장소와 일시", "예매와 공개 범위"];
const modes = { FREE_GENERAL_ADMISSION: "무료 자유석", NONE: "티켓 없는 공연" } as const;
const slugPattern = "\\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\\s*";
const blank: Draft = {
  name: "",
  slug: "",
  venueName: "",
  venueLocation: "",
  startsAt: "",
  endsAt: "",
  ticketingMode: "FREE_GENERAL_ADMISSION",
  capacity: "",
  bookingOpensAt: "",
};

// The draft is kept in memory, so going back a step or changing the host club (a new address) keeps what
// was typed (D40). The tab's session storage keeps a copy across a reload; a browser that refuses it
// loses only that. It holds no personal data and goes when the draft is saved or cancelled.
const storageKey = "stage.studio.show-draft";
const listeners = new Set<() => void>();
let memory: string | undefined;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function readStored(): string {
  if (memory === undefined) {
    try {
      memory = sessionStorage.getItem(storageKey) ?? "";
    } catch {
      memory = "";
    }
  }
  return memory;
}
function store(draft: Draft | undefined) {
  memory = draft ? JSON.stringify(draft) : "";
  try {
    if (draft) sessionStorage.setItem(storageKey, memory);
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Without storage the draft lives as long as the page.
  }
  listeners.forEach((listener) => listener());
}
function parse(raw: string | null): Draft {
  if (!raw) return blank;
  try {
    return { ...blank, ...(JSON.parse(raw) as Partial<Draft>) };
  } catch {
    return blank;
  }
}

const basicsDone = (draft: Draft) => Boolean(draft.name.trim() && draft.slug.trim());
const laterThan = (end: string, start: string) => Boolean(end && start && end > start);
const placeDone = (draft: Draft) => Boolean(draft.venueName.trim() && laterThan(draft.endsAt, draft.startsAt));

// 2027년 3월 14일 19:00–20:00, the mockup's summary of two local inputs.
function scheduleText(startsAt: string, endsAt: string): string {
  if (!startsAt || !endsAt) return "미정";
  const [day, time] = startsAt.split("T");
  const [endDay, endTime] = endsAt.split("T");
  const [year, month, date] = day.split("-").map(Number);
  return `${year}년 ${month}월 ${date}일 ${time}–${day === endDay ? endTime : `${endDay} ${endTime}`}`;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string };

function Field({ label, hint, error, ...input }: FieldProps) {
  return (
    <Labeled label={label} hint={hint} error={error}>
      {(described) => (
        <input className="s-input" aria-invalid={error ? true : undefined} aria-describedby={described} {...input} />
      )}
    </Labeled>
  );
}

// S114, S205, S206: the three steps of making a show in one address (D40). The step is in the query, so the
// browser's back goes a step back. Nothing is made until 초안 저장.
export function CreateWizard({ clubId, hosts, step }: { clubId: string; hosts: Host[]; step: Step }) {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, readStored, () => null);
  const ready = raw !== null;
  const draft = useMemo(() => parse(raw), [raw]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [reviewing, setReviewing] = useState(false);
  const [pending, startTransition] = useTransition();
  const leaving = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  const base = `/clubs/${encodeURIComponent(clubId)}/shows/new`;
  const host = hosts.find((club) => club.clubId === clubId) ?? hosts[0];
  const free = draft.ticketingMode === "FREE_GENERAL_ADMISSION";

  // A later step opened by its address before the earlier ones are done goes back to the first undone.
  useEffect(() => {
    if (!ready || leaving.current) return;
    if (step > 1 && !basicsDone(draft)) router.replace(`${base}?step=1`);
    else if (step > 2 && !placeDone(draft)) router.replace(`${base}?step=2`);
  }, [ready, step, draft, base, router]);

  // Moving to another step puts the reader at its title.
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    title.current?.focus();
  }, [step]);

  useEffect(() => {
    if (reviewing) summary.current?.focus();
  }, [reviewing]);

  const change = (name: keyof Draft, value: string) => {
    store({ ...draft, [name]: value });
    if (fields[name]) {
      setFields((current) => {
        const rest = { ...current };
        delete rest[name];
        return rest;
      });
    }
    setReviewing(false);
  };
  const bind = (name: Exclude<keyof Draft, "ticketingMode">) => ({
    name,
    value: draft[name],
    error: fields[name],
    onChange: (event: { target: { value: string } }) => change(name, event.target.value),
  });
  const go = (to: Step) => {
    setReviewing(false);
    router.push(`${base}?step=${to}`);
  };
  const next = (to: Step) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    if (to === 3 && !laterThan(draft.endsAt, draft.startsAt)) {
      setFields({ ...fields, endsAt: "종료 예정 시각은 시작 이후로 입력해 주세요." });
      return;
    }
    go(to);
  };
  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    const capacity = draft.capacity.trim();
    if (free && capacity && !(/^\d{1,6}$/.test(capacity) && Number(capacity) >= 1 && Number(capacity) <= 100000)) {
      setFields({ ...fields, capacity: "정원을 1 이상의 숫자로 적어 주세요." });
      return;
    }
    setReviewing(true);
  };
  const save = () => {
    setError(undefined);
    startTransition(async () => {
      const sent = free ? draft : { ...draft, capacity: "", bookingOpensAt: "" };
      const result = await saveDraft(host.clubId, sent);
      if (result.href) {
        leaving.current = true;
        store(undefined);
        router.push(result.href);
        return;
      }
      setError(result.error);
      setFields(result.fields ?? {});
      if (result.step && result.step !== 3) go(result.step);
    });
  };
  const cancel = () => {
    leaving.current = true;
    store(undefined);
    router.push("/");
  };

  const notice = <Notice state={{ error: reviewing ? undefined : error }} />;
  return (
    <section className="s-create" aria-labelledby="create-step">
      <ol className="s-create-steps" aria-label="공연 만들기 단계">
        {stepNames.map((name, index) => (
          <li key={name} aria-current={index + 1 === step ? "step" : undefined}>{index + 1} {name}</li>
        ))}
      </ol>
      <h2 id="create-step" ref={title} tabIndex={-1}>{stepNames[step - 1]}</h2>

      {step === 1 && (
        <form onSubmit={next(2)} aria-label="기본 정보">
          {notice}
          {hosts.length > 1 ? (
            <Labeled label="주최 동아리">
              {(described) => (
                <select
                  className="s-input" value={host.clubId} aria-describedby={described}
                  onChange={(event) => router.replace(`/clubs/${encodeURIComponent(event.target.value)}/shows/new?step=1`)}
                >
                  {hosts.map((club) => <option key={club.clubId} value={club.clubId}>{club.name}</option>)}
                </select>
              )}
            </Labeled>
          ) : (
            <Field label="주최 동아리" value={host.name} readOnly />
          )}
          <Field label="공연 이름" required maxLength={100} {...bind("name")} />
          {/* D34: the show shows its club's genre, chosen when the club applied, and keeps no genre of its own. */}
          <Field label="공연 장르" value={clubGenreNames[host.genre]} readOnly />
          <Field
            label="공연 주소" required maxLength={60} pattern={slugPattern} autoCapitalize="none" spellCheck={false}
            placeholder="예: spring-frequency" title="영문 소문자, 숫자, 하이픈(-)으로 60자까지" {...bind("slug")}
          />
          <button type="submit" className="s-cta">다음</button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={next(3)} aria-label="장소와 일시">
          {notice}
          <Field label="주소 또는 장소 이름" type="search" placeholder="예: 학생회관" disabled />
          <button type="button" className="s-gray" disabled>주소 검색</button>
          <p className="s-create-note">주소 검색과 지도는 준비 중입니다. 위치는 상세 주소에 적어 주세요.</p>
          <Field label="공연장 이름" required maxLength={100} {...bind("venueName")} />
          <Field label="상세 주소 (선택)" maxLength={100} placeholder="예: 학생회관 2층 대강당" {...bind("venueLocation")} />
          <Field label="공연 시작 예정" type="datetime-local" required {...bind("startsAt")} />
          <Field label="공연 종료 예정" type="datetime-local" required {...bind("endsAt")} />
          <button type="submit" className="s-cta">다음</button>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={review} noValidate aria-label="예매와 공개 범위">
          {notice}
          <Labeled label="예매 방식">
            {(described) => (
              <select
                className="s-input" name="ticketingMode" value={draft.ticketingMode} aria-describedby={described}
                onChange={(event) => change("ticketingMode", event.target.value)}
              >
                {(Object.keys(modes) as (keyof typeof modes)[]).map((mode) => <option key={mode} value={mode}>{modes[mode]}</option>)}
              </select>
            )}
          </Labeled>
          <Labeled label="공연 공개 범위" hint="공개 범위 선택은 준비 중입니다.">
            {(described) => (
              <select className="s-input" disabled aria-describedby={described} defaultValue="all">
                <option value="all">전체 공개</option>
              </select>
            )}
          </Labeled>
          {free && (
            <div>
              <Field label="예매 정원" type="number" min={1} max={100000} inputMode="numeric" {...bind("capacity")} />
              <Field label="예매 오픈 시각" type="datetime-local" {...bind("bookingOpensAt")} />
            </div>
          )}
          <button type="submit" className="s-cta">입력 내용 확인</button>
          {reviewing && (
            <section className="s-review" aria-labelledby="create-review">
              <h3 id="create-review" ref={summary} tabIndex={-1}>입력 요약</h3>
              <dl>
                {[
                  ["주최 동아리", host.name],
                  ["공연 이름", draft.name.trim()],
                  ["장소", [draft.venueName.trim(), draft.venueLocation.trim()].filter(Boolean).join(" · ")],
                  ["일시", scheduleText(draft.startsAt, draft.endsAt)],
                  ["예매 방식", modes[draft.ticketingMode]],
                  ["공개 범위", "전체 공개"],
                  ...(free
                    ? [
                      ["정원", draft.capacity.trim() ? `${Number(draft.capacity)}명` : "미입력"],
                      ["예매 오픈", draft.bookingOpensAt.replace("T", " ") || "미입력"],
                    ]
                    : []),
                ].map(([term, value]) => (
                  <div key={term}><dt>{term}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <div className="s-review-row">
                <button type="button" className="s-review-edit" onClick={() => go(1)}>기본 정보 수정</button>
                <button type="button" className="s-review-edit" onClick={() => go(2)}>장소와 일시 수정</button>
              </div>
              <Notice state={{ error }} />
              <div className="s-review-row">
                <button type="button" className="s-review-save" onClick={save} disabled={pending}>
                  {pending ? "저장하는 중" : "초안 저장"}
                </button>
                <button type="button" className="s-review-cancel" onClick={cancel} disabled={pending}>취소</button>
              </div>
            </section>
          )}
        </form>
      )}
    </section>
  );
}
