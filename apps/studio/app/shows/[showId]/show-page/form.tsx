"use client";

import Link from "next/link";
import { useActionState, useId, useState, useTransition, type ReactNode } from "react";
import type { StudioShow } from "../../../../lib/api";
import type { FormState } from "../../../../lib/messages";
import { Icon } from "../../../ui/icons";
import { deletePoster, deleteShowPhoto, saveShowPage, uploadPoster, uploadShowPhoto, type PageFormState } from "../actions";

type Values = Record<"name" | "startsAt" | "endsAt" | "venueName" | "venueLocation" | "description" | "venueGuide" | "notice", string>;

function Field({ label, optional, error, wide, children }: {
  label: string;
  optional?: boolean;
  error?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="s-field" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <span className="s-l">{label}{optional && <small>선택</small>}</span>
      {children}
      {error && <span className="s-field-error">{error}</span>}
    </label>
  );
}

// The poster: shown at the top of the pamphlet and on cards (D35). Choosing a file sends it at once.
// The upload form sits outside the page form, since forms do not nest; the file input names it.
// Taking the poster away asks once more, since the file is gone from STAGE after it.
function Poster({ posterUrl, readOnly, formId, state, pending, onRemove }: {
  posterUrl: string | null;
  readOnly: boolean;
  formId: string;
  state: FormState;
  pending: boolean;
  onRemove: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  return (
    <div className="s-poster-box">
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
      {posterUrl ? <img src={posterUrl} alt="현재 포스터" /> : <span className="s-no-poster">포스터 없음</span>}
      {!readOnly && (
        <>
          <label className="s-up" aria-busy={pending || undefined}>
            <Icon name="plus" size={18} stroke={1.9} />
            {pending ? (removing ? "지우는 중…" : "올리는 중…") : posterUrl ? "포스터 바꾸기" : "포스터 올리기"}
            <input type="file" name="poster" accept="image/jpeg,image/png,image/webp" form={formId} disabled={pending}
              onChange={(event) => {
                if (!event.currentTarget.files?.length) return;
                setRemoving(false);
                event.currentTarget.form?.requestSubmit();
              }} />
          </label>
          {posterUrl && !asking && (
            <button type="button" className="s-link s-poster-remove" disabled={pending} onClick={() => setAsking(true)}>포스터 지우기</button>
          )}
          {posterUrl && asking && (
            <div className="s-poster-confirm" role="group" aria-label="포스터 지우기 확인">
              <p className="s-attention">포스터를 지울까요? 팸플릿과 공연 카드에서 포스터가 빠집니다.</p>
              <span>
                <button type="button" className="s-pull" onClick={() => setAsking(false)}>취소</button>
                <button type="button" className="s-pull s-pull-danger" onClick={() => { setAsking(false); setRemoving(true); onRemove(); }}>지우기</button>
              </span>
            </div>
          )}
          {state.error && <p role="alert" className="s-hint" data-tone="error">{state.error}</p>}
          {state.done && <p role="status" className="s-hint" data-tone="done">{state.done}</p>}
        </>
      )}
    </div>
  );
}

const maxPhotos = 8;

// What adding the chosen photos came to: how many went up, and why the rest did not.
function addedNote(added: number, left: number, last: FormState & { full?: boolean }): FormState {
  const skipped = left > 0 ? ` 8장까지라 ${left}장은 올리지 않았습니다.` : "";
  if (!last.error) return { done: `사진 ${added}장을 더했습니다.${skipped}` };
  if (added === 0) return { error: last.error };
  return { error: `사진 ${added}장을 더한 뒤 멈췄습니다. ${last.full ? "공연 대표 사진은 8장까지입니다." : last.error}` };
}

// The show photos (D35, R60): up to eight, shown in the pamphlet under the description in the order
// they were added. Several may be chosen at once; they go up one request each, up to the room left.
// Taking one away is one press, as in the mockup, and the rest keep their order.
function Photos({ showId, photos, readOnly }: { showId: string; photos: StudioShow["photos"]; readOnly: boolean }) {
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  const full = photos.length >= maxPhotos;
  const add = (files: File[]) => start(async () => {
    const chosen = files.slice(0, maxPhotos - photos.length);
    let added = 0;
    let last: FormState & { full?: boolean } = {};
    for (const file of chosen) {
      const form = new FormData();
      form.set("photo", file);
      last = await uploadShowPhoto(showId, form);
      if (last.error) break;
      added += 1;
    }
    setState(addedNote(added, files.length - chosen.length, last));
  });
  const remove = (photoId: string) => start(async () => setState(await deleteShowPhoto(showId, photoId)));
  return (
    <div className="s-photos" aria-busy={pending || undefined}>
      <p>공연 대표 사진 <b>{photos.length}</b>/{maxPhotos} · 올린 순서대로 팸플릿에 보입니다.</p>
      <div className="s-photo-grid">
        {photos.map((photo, index) => (
          <figure key={photo.photoId}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
            {photo.url ? <img src={photo.url} alt={`공연 사진 ${index + 1}`} /> : <span className="s-no-photo">사진 {index + 1}</span>}
            {!readOnly && (
              <button type="button" aria-label={`공연 사진 ${index + 1} 삭제`} disabled={pending} onClick={() => remove(photo.photoId)}>
                <Icon name="x" size={14} stroke={1.9} />
              </button>
            )}
          </figure>
        ))}
        {!readOnly && !full && (
          <label className="s-add-photo" aria-disabled={pending || undefined}>
            <Icon name="plus" size={20} stroke={1.9} /><span>{pending ? "올리는 중…" : "사진 추가"}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={pending} aria-label="공연 대표 사진 추가"
              onChange={(event) => {
                const files = [...(event.currentTarget.files ?? [])];
                event.currentTarget.value = "";
                if (files.length) add(files);
              }} />
          </label>
        )}
      </div>
      {!readOnly && full && !state.error && !state.done && <p className="s-hint">8장을 모두 올렸습니다. 다른 사진을 올리려면 먼저 사진을 지워 주세요.</p>}
      {state.error && <p role="alert" className="s-hint" data-tone="error">{state.error}</p>}
      {state.done && !pending && <p role="status" className="s-hint" data-tone="done">{state.done}</p>}
    </div>
  );
}

export function ShowPageForm({ showId, previewHref, slug, slugPrefix, posterUrl, photos, published, readOnly, readOnlyNote, saved, initial }: {
  showId: string;
  previewHref: string;
  slug: string;
  slugPrefix: string;
  posterUrl: string | null;
  photos: StudioShow["photos"];
  published: boolean;
  readOnly: boolean;
  readOnlyNote: string;
  saved: { startsAt: string | null; endsAt: string | null };
  initial: Values;
}) {
  const [state, action, pending] = useActionState(
    (previous: PageFormState, form: FormData) => saveShowPage(showId, saved, previous, form), {},
  );
  // Putting and taking away the poster share one state, so only the last result shows.
  const [posterState, posterAction, posterPending] = useActionState(
    (previous: FormState, input: FormData | "remove") =>
      input === "remove" ? deletePoster(showId) : uploadPoster(showId, previous, input), {},
  );
  const [, startTransition] = useTransition();
  const posterForm = useId();
  const values = { ...initial, ...(state.values as Partial<Values> | undefined) };
  const error = (name: keyof Values) => state.fields?.[name];
  const invalid = (name: keyof Values) => (state.fields?.[name] ? true : undefined);
  return (
    <>
      {!readOnly && <form id={posterForm} action={posterAction} hidden />}
      <form className="s-body s-form" action={action} aria-label="공연 페이지">
        <div className="s-form-head">
          <p>{readOnly ? readOnlyNote : "관객이 보는 팸플릿입니다. 저장하면 바로 바뀝니다."}</p>
          <Link href={previewHref} className="s-btn-gray"><Icon name="eye" size={16} stroke={1.9} />미리보기</Link>
        </div>
        <fieldset disabled={readOnly} className="s-fieldset">
          <section className="s-sec" id="basic" aria-labelledby="basic-title">
            <h3 id="basic-title">기본 정보</h3>
            <div className="s-grid2">
              <Field label="공연 이름" error={error("name")}>
                <input name="name" defaultValue={values.name} required maxLength={100} aria-invalid={invalid("name")} />
              </Field>
              <label className="s-field">
                <span className="s-l">공연 주소</span>
                <span className="s-slug"><span>{slugPrefix}</span><input value={slug} readOnly aria-label="공연 주소" /></span>
                <small>{published ? "공개한 뒤에는 주소를 바꿀 수 없습니다." : "주소는 공연을 만들 때 정했습니다."}</small>
              </label>
            </div>
          </section>

          <section className="s-sec" id="media" aria-labelledby="media-title">
            <h3 id="media-title">포스터와 사진 <small>선택</small></h3>
            <div className="s-media">
              <Poster posterUrl={posterUrl} readOnly={readOnly} formId={posterForm} state={posterState} pending={posterPending}
                onRemove={() => startTransition(() => posterAction("remove"))} />
              <Photos showId={showId} photos={photos} readOnly={readOnly} />
            </div>
          </section>

          <section className="s-sec" id="when" aria-labelledby="when-title">
            <h3 id="when-title">일정과 장소</h3>
            <div className="s-grid2">
              <Field label="공연 시작" error={error("startsAt")}>
                <input name="startsAt" type="datetime-local" defaultValue={values.startsAt} required={published} aria-invalid={invalid("startsAt")} />
              </Field>
              <Field label="공연 종료" error={error("endsAt")}>
                <input name="endsAt" type="datetime-local" defaultValue={values.endsAt} aria-invalid={invalid("endsAt")} />
              </Field>
              <Field label="공연장 이름" error={error("venueName")}>
                <input name="venueName" defaultValue={values.venueName} maxLength={100} required={published} placeholder="예: 학생회관 대강당"
                  aria-invalid={invalid("venueName")} />
              </Field>
              <Field label="위치" optional error={error("venueLocation")}>
                <input name="venueLocation" defaultValue={values.venueLocation} maxLength={100} placeholder="건물과 층" aria-invalid={invalid("venueLocation")} />
              </Field>
            </div>
          </section>

          <section className="s-sec" id="intro" aria-labelledby="intro-title">
            <h3 id="intro-title">공연 소개</h3>
            <Field label="팸플릿 맨 위에 보이는 소개" error={error("description")}>
              <textarea name="description" rows={4} defaultValue={values.description} maxLength={5000}
                placeholder="어떤 공연인지 두세 문장으로 적어 주세요." aria-invalid={invalid("description")} />
            </Field>
          </section>

          <section className="s-sec" id="guide" aria-labelledby="guide-title">
            <h3 id="guide-title">안내와 유의사항</h3>
            <div className="s-grid2">
              <Field label="공연장 안내" error={error("venueGuide")}>
                <textarea name="venueGuide" rows={4} defaultValue={values.venueGuide} maxLength={2000}
                  placeholder="예: 학생회관 정문에서 오른쪽 계단으로 올라오세요." aria-invalid={invalid("venueGuide")} />
              </Field>
              <Field label="유의사항" error={error("notice")}>
                <textarea name="notice" rows={4} defaultValue={values.notice} maxLength={2000}
                  placeholder="예: 공연장 안 음식물 반입은 어려워요." aria-invalid={invalid("notice")} />
              </Field>
            </div>
          </section>

          <section className="s-sec" id="scope" aria-labelledby="scope-title">
            <h3 id="scope-title">공개 범위</h3>
            <div className="s-radios" role="radiogroup" aria-labelledby="scope-title" aria-describedby="scope-note">
              {[
                ["전체 공개", "LIVE 탐색과 검색에 보입니다."],
                ["링크 공개", "링크를 받은 사람만 열 수 있습니다."],
                ["비공개", "참여자와 임원진만 봅니다."],
              ].map(([label, hint], index) => (
                <label key={label} className="s-radio">
                  <input type="radio" name="visibility" defaultChecked={index === 0} disabled />
                  <span><b>{label}</b><small>{hint}</small></span>
                </label>
              ))}
            </div>
            <p id="scope-note" className="s-hint">공개 범위는 준비 중입니다. 지금은 공개한 공연을 누구나 링크로 엽니다.</p>
          </section>
        </fieldset>

        {!readOnly && (
          <div className="s-savebar">
            {state.confirmEnd && <input type="hidden" name="confirmEnd" value="yes" />}
            <div className="s-save-note" aria-live="polite">
              {state.confirmEnd && <p role="alert" className="s-hint">공연 종료를 지난 시각으로 정하면 공연이 바로 종료됩니다.</p>}
              {state.error && <p role="alert" className="s-hint" data-tone="error">{state.error}</p>}
              {state.done && !pending && <p className="s-hint" data-tone="done">{state.done}</p>}
            </div>
            <button type="submit" className="s-btn" disabled={pending}>
              {pending ? "저장하는 중…" : state.confirmEnd ? "종료하고 저장" : "저장"}
            </button>
          </div>
        )}
      </form>
    </>
  );
}
