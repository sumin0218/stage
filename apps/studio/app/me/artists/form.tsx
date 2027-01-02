"use client";

import { useActionState, useId } from "react";
import type { MyArtist } from "../../../lib/api";
import type { FormState } from "../../../lib/messages";
import { Notice, Submit } from "../../ui/form";
import { changeMyArtistPhoto, saveMyArtist } from "../actions";
import { PhotoPicker } from "../photo";

// One linked profile of S087: its picture, name and club, then the bio, the Instagram handle and the two
// consents (사진과 소개 공개, 인스타그램 공개). The audience pamphlet follows the next request (api.md).
export function MyArtistSection({ artist, first }: { artist: MyArtist; first: boolean }) {
  const [state, action, pending] = useActionState(saveMyArtist.bind(null, artist.artistId), {} as FormState);
  const ids = { bio: useId(), handle: useId(), handleHint: useId() };
  const values = state.values ?? {};
  // After a refused save the form is drawn again, so each field keeps what was sent, consents included:
  // an opt-out typed beside a wrong handle must not fall back to the saved consent.
  const consent = (name: "profilePublicConsent" | "instagramPublicConsent") =>
    name in values ? values[name] === "1" : artist[name];
  return (
    <section className={first ? "s-artist" : "s-artist s-mp-next"} aria-label={`${artist.name} · ${artist.club.name}`}>
      <div className="s-mp-head s-mp-top">
        {first && (
          <>
            <h2 className="s-artists-title">공개 범위</h2>
            <p>내 계정에 연결된 프로필입니다.</p>
          </>
        )}
        <span className="s-artist-pic">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
          {artist.photoUrl ? <img src={artist.photoUrl} alt={`${artist.name} 사진`} /> : <b aria-hidden="true">{artist.name.slice(0, 1)}</b>}
        </span>
        <PhotoPicker
          change={changeMyArtistPhoto.bind(null, artist.artistId)}
          hasPhoto={Boolean(artist.photoUrl)}
          what="아티스트 사진"
        />
        <dl>
          <div className="s-mkv"><dt>아티스트</dt><dd>{artist.name}</dd></div>
          <div className="s-mkv"><dt>동아리</dt><dd>{artist.club.name}</dd></div>
        </dl>
      </div>
      <form action={action} className="s-mp-form s-profile" aria-label={`${artist.name} 공개 범위`}>
        <Notice state={state} />
        {state.done && <p role="status" className="s-mine-done">{state.done}</p>}
        <label className="s-label" htmlFor={ids.bio}>소개</label>
        <textarea
          id={ids.bio} name="bio" className="s-input" maxLength={1000} placeholder="관객에게 보일 소개"
          defaultValue={values.bio ?? artist.bio ?? ""} aria-invalid={state.fields?.bio ? true : undefined}
        />
        {state.fields?.bio && <span className="s-field-error">{state.fields.bio}</span>}
        <label className="s-label" htmlFor={ids.handle}>인스타그램 아이디</label>
        <div className="s-handle">
          <span aria-hidden="true">@</span>
          <input
            id={ids.handle} name="instagramHandle" className="s-input" maxLength={31} autoCapitalize="none" spellCheck={false}
            placeholder="instagram_id" defaultValue={values.instagramHandle ?? artist.instagramHandle ?? ""}
            aria-describedby={ids.handleHint} aria-invalid={state.fields?.instagramHandle ? true : undefined}
          />
        </div>
        <small id={ids.handleHint}>영문, 숫자, 마침표, 밑줄로 30자까지 적습니다.</small>
        {state.fields?.instagramHandle && <span className="s-field-error">{state.fields.instagramHandle}</span>}
        <div className="s-agrees">
          <label className="s-agree">
            <input type="checkbox" name="profilePublicConsent" defaultChecked={consent("profilePublicConsent")} />
            사진과 소개 공개
          </label>
          <label className="s-agree">
            <input type="checkbox" name="instagramPublicConsent" defaultChecked={consent("instagramPublicConsent")} />
            인스타그램 공개
          </label>
        </div>
        <p className="s-mp-note">공개 동의는 본인만 바꿀 수 있습니다.</p>
        <Submit pending={pending} idle="저장" busy="저장하는 중" />
      </form>
    </section>
  );
}
