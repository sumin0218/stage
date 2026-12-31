"use client";

import { useActionState, useState } from "react";
import type { TicketingMode, TicketType } from "../../../../../lib/api";
import type { FormState } from "../../../../../lib/messages";
import { saveBooking } from "./actions";

export interface QuotaRow {
  artistId: string;
  name: string;
  quota: number;
  inLineup: boolean;
}

type Initial = Record<"mode" | "bookingOpensAt" | "capacity" | TicketType, string>;

const kinds: { type: TicketType; label: string; hint: string; bar: string }[] = [
  { type: "GENERAL", label: "일반 예매", hint: "회원이 직접 예매", bar: "a" },
  { type: "PERFORMER_INVITE", label: "출연자 초대", hint: "출연자별 한도로 나눔", bar: "b" },
  { type: "GUEST_INVITE", label: "관계자 초대", hint: "임원진이 링크 발급", bar: "b2" },
  { type: "WALK_IN", label: "현장 입장", hint: "공연 당일 발급", bar: "d" },
];

const number = (value: string) => Math.max(0, Number(value) || 0);

export function BookingForm({ showId, published, savedMode, initial, quotas }: {
  showId: string;
  published: boolean;
  savedMode: TicketingMode;
  initial: Initial;
  quotas: QuotaRow[];
}) {
  const [state, action, pending] = useActionState(
    (previous: FormState, form: FormData) => saveBooking(showId, published, savedMode, previous, form), {},
  );
  // Every field is controlled: React resets a form after its action, and a failed save keeps what was typed.
  const [mode, setMode] = useState(initial.mode);
  const [opens, setOpens] = useState(initial.bookingOpensAt);
  const [capacity, setCapacity] = useState(initial.capacity);
  const [parts, setParts] = useState<Record<TicketType, string>>({
    GENERAL: initial.GENERAL,
    PERFORMER_INVITE: initial.PERFORMER_INVITE,
    GUEST_INVITE: initial.GUEST_INVITE,
    WALK_IN: initial.WALK_IN,
  });
  const [limits, setLimits] = useState<Record<string, string>>(
    Object.fromEntries(quotas.map((row) => [row.artistId, String(row.quota)])),
  );
  const cap = number(capacity);
  const sum = kinds.reduce((total, kind) => total + number(parts[kind.type]), 0);
  const allocated = sum === cap;
  const performer = number(parts.PERFORMER_INVITE);
  const limitSum = Object.values(limits).reduce((total, value) => total + number(value), 0);
  const limited = limitSum <= performer;
  const free = mode === "FREE_GENERAL_ADMISSION";
  const field = (name: string) => state.fields?.[name];

  return (
    <form className="s-body s-form" action={action} noValidate aria-label="예매 설정">
      <section className="s-sec" id="book" aria-labelledby="book-title">
        <h3 id="book-title">예매 방식과 오픈</h3>
        <div className="s-grid2">
          <label className="s-field">
            <span className="s-l">예매 방식</span>
            <select name="mode" value={mode} disabled={published} onChange={(event) => setMode(event.target.value)}>
              <option value="FREE_GENERAL_ADMISSION">무료 자유석</option>
              <option value="NONE">티켓 없는 공연</option>
            </select>
            {published && <small>공개한 뒤에는 예매 방식을 바꿀 수 없습니다.</small>}
          </label>
          {free && (
            <label className="s-field">
              <span className="s-l">예매 오픈</span>
              <input type="datetime-local" name="bookingOpensAt" value={opens} onChange={(event) => setOpens(event.target.value)}
                aria-invalid={field("bookingOpensAt") ? true : undefined} />
              {field("bookingOpensAt") && <span className="s-field-error">{field("bookingOpensAt")}</span>}
            </label>
          )}
        </div>
        {!free && <p className="s-hint">티켓 없는 공연에는 예매와 입장 메뉴가 없습니다. 저장하면 공연 준비로 돌아갑니다.</p>}
      </section>

      {free && (
        <>
          <section className="s-sec" id="alloc" aria-labelledby="alloc-title">
            <h3 id="alloc-title">정원과 배정</h3>
            <label className="s-field s-cap">
              <span className="s-l">정원</span>
              <input type="number" min={0} inputMode="numeric" name="capacity" value={capacity}
                onChange={(event) => setCapacity(event.target.value)} aria-invalid={field("capacity") ? true : undefined} />
              {field("capacity") && <span className="s-field-error">{field("capacity")}</span>}
            </label>
            <div className="s-meter s-alloc-bar" aria-hidden="true">
              {kinds.map((kind) => <i key={kind.type} className={kind.bar} style={{ flex: number(parts[kind.type]) || 0.0001 }} />)}
            </div>
            <div className="s-grid4">
              {kinds.map((kind) => (
                <label key={kind.type} className="s-field s-num">
                  <span>{kind.label}</span>
                  <input type="number" min={0} inputMode="numeric" name={`allocation.${kind.type}`} value={parts[kind.type]}
                    onChange={(event) => setParts({ ...parts, [kind.type]: event.target.value })}
                    aria-invalid={field(`allocation.${kind.type}`) ? true : undefined} />
                  <small>{field(`allocation.${kind.type}`) ?? kind.hint}</small>
                </label>
              ))}
            </div>
            <p className="s-sum" data-ok={allocated} aria-live="polite">
              {allocated
                ? `배정 합계 ${sum}석 · 정원과 같습니다`
                : sum > cap ? `배정 합계가 정원보다 ${sum - cap}석 많습니다` : `아직 ${cap - sum}석을 배정하지 않았습니다`}
            </p>
          </section>

          <section className="s-sec" id="quota" aria-labelledby="quota-title">
            <h3 id="quota-title">출연자별 초대 한도</h3>
            <p className="s-hint">출연자 초대 안에서 나눕니다. 임원진이 한도 안에서 초대 링크를 만들어 출연자에게 전합니다.</p>
            {quotas.length ? (
              <div className="s-quotas">
                {quotas.map((row) => (
                  <label key={row.artistId} className="s-qrow">
                    <span><b>{row.name}</b><small>{row.inLineup ? "라인업" : "라인업에서 빠짐 · 남은 한도"}</small></span>
                    <input type="hidden" name="artistId" value={row.artistId} />
                    <input type="number" min={0} inputMode="numeric" name={`quota.${row.artistId}`} value={limits[row.artistId] ?? "0"}
                      aria-label={`${row.name} 초대 한도`} aria-invalid={field(`quota.${row.artistId}`) ? true : undefined}
                      onChange={(event) => setLimits({ ...limits, [row.artistId]: event.target.value })} />
                    <span className="s-unit">매</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="s-empty">라인업이 비어 있습니다. 참여자 탭에서 아티스트를 넣어 주세요.</p>
            )}
            <p className="s-sum" data-ok={limited} aria-live="polite">
              {limited ? `한도 합계 ${limitSum}매 / 출연자 초대 ${performer}매` : `한도 합계가 출연자 초대보다 ${limitSum - performer}매 많습니다`}
            </p>
          </section>
        </>
      )}

      <div className="s-savebar">
        <div className="s-save-note" aria-live="polite">
          {state.error && <p role="alert" className="s-hint" data-tone="error">{state.error}</p>}
          {state.done && !pending && <p className="s-hint" data-tone="done">{state.done}</p>}
        </div>
        <button type="submit" className="s-btn" disabled={pending}>{pending ? "저장하는 중…" : "저장"}</button>
      </div>
    </form>
  );
}
