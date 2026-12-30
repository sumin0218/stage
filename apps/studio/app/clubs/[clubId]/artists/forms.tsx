"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { ClubMember, StudioArtist } from "../../../../lib/api";
import type { FormState } from "../../../../lib/messages";
import { Field, SelectField, TextArea } from "../../../form-parts";

type ArtistAction = (state: FormState, payload: FormData) => Promise<FormState>;

export function ArtistForm({ action, artist, members, cancel }: {
  action: ArtistAction; artist?: StudioArtist; members: ClubMember[]; cancel: string;
}) {
  const [state, submit, pending] = useActionState(action, {});
  const [linked, setLinked] = useState(artist?.account?.accountId ?? "");
  const options = [{ value: "", label: "연결 안 함 (외부 게스트)" }, ...members.map((member) => ({
    value: member.accountId, label: member.name,
  }))];
  if (artist?.account && !options.some((option) => option.value === artist.account?.accountId)) {
    options.push({ value: artist.account.accountId, label: artist.account.name });
  }
  return (
    <form action={submit} className="artist-form">
      <Field name="name" label="아티스트 이름" required maxLength={50} defaultValue={state.values?.name ?? artist?.name ?? ""} error={state.fields?.name} />
      <Field name="slug" label="주소 이름" required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*"
        defaultValue={state.values?.slug ?? artist?.slug ?? ""} error={state.fields?.slug} />
      <SelectField name="accountId" label="연결할 부원" options={options} value={linked}
        onChange={(event) => setLinked(event.target.value)} error={state.fields?.accountId} />
      {linked ? <p className="artist-note">연결된 부원이 소개와 공개 동의를 관리해요.</p> : (
        <>
          <TextArea name="bio" label="소개" maxLength={1000} defaultValue={state.values?.bio ?? artist?.bio ?? ""} error={state.fields?.bio} />
          <label className="artist-check"><input name="photoPublicConsent" type="checkbox" defaultChecked={state.values ? state.values.photoConsent === "true" : artist?.photoPublicConsent} />사진 공개에 동의했어요.</label>
          <label className="artist-check"><input name="bioPublicConsent" type="checkbox" defaultChecked={state.values ? state.values.bioConsent === "true" : artist?.bioPublicConsent} />소개 공개에 동의했어요.</label>
        </>
      )}
      {state.error && <p role="alert" className="artist-error">{state.error}</p>}
      <button type="submit" className="artist-primary" disabled={pending}>{pending ? "저장 중" : artist ? "변경 저장" : "등록"}</button>
      <Link className="artist-text" href={cancel}>취소</Link>
    </form>
  );
}

export function PhotoForm({ upload, remove, hasPhoto }: { upload: ArtistAction; remove: ArtistAction; hasPhoto: boolean }) {
  const [uploadState, uploadAction, uploading] = useActionState(upload, {});
  const [removeState, removeAction, removing] = useActionState(remove, {});
  return (
    <>
      <form action={uploadAction} className="artist-form">
        <Field label="아티스트 사진" name="photo" type="file" accept="image/*" required />
        {uploadState.error && <p role="alert" className="artist-error">{uploadState.error}</p>}
        <button className="artist-quiet" disabled={uploading || removing}>{uploading ? "업로드 중" : "사진 저장"}</button>
      </form>
      {hasPhoto && (
        <form action={removeAction} className="artist-form">
          {removeState.error && <p role="alert" className="artist-error">{removeState.error}</p>}
          <button className="artist-text" disabled={uploading || removing}>사진 삭제</button>
        </form>
      )}
    </>
  );
}

export function DeleteForm({ action, cancel }: { action: ArtistAction; cancel: string }) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form className="artist-form" action={submit}>
      {state.error && <p role="alert" className="artist-error">{state.error}</p>}
      <button className="artist-primary" disabled={pending}>{pending ? "삭제 중" : "삭제 확정"}</button>
      <Link className="artist-text" href={cancel}>취소</Link>
    </form>
  );
}
