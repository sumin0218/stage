"use client";

import { useActionState, useState } from "react";
import type { ClubJoinLink } from "../../../lib/api";
import { formatShowTime } from "../../../lib/datetime";
import { Done, Notice } from "../../form-parts";
import { createJoinLink, disableJoinLink, type JoinLinkState } from "./actions";

const empty: JoinLinkState = {};

type Confirming = "new" | "off" | undefined;

// UC-29 for officers. The address carries the link's token, which the API gives only in the answer
// that makes the link, so the address is shown once, right after making it. Later the sheet shows who
// made the live link and when.
export function JoinLinkSheet({ clubId, live, unknown }: {
  clubId: string;
  live: ClubJoinLink | null;
  unknown: boolean;
}) {
  const [confirming, setConfirming] = useState<Confirming>(undefined);
  const [made, createAction, creating] = useActionState(async () => {
    const next = await createJoinLink(clubId);
    setConfirming(undefined);
    return next;
  }, empty);
  const [off, disableAction, disabling] = useActionState(async () => {
    const next = await disableJoinLink(clubId);
    setConfirming(undefined);
    return next;
  }, empty);
  const pending = creating || disabling;
  // The new address only while that link is the live one: another officer may have made a newer one.
  const fresh = made.token && made.joinLinkId === live?.joinLinkId ? made.token : undefined;

  if (unknown) return <p className="form-note">지금은 가입 링크를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>;

  return (
    <div className="stage-form">
      <Notice state={made} />
      <Notice state={off} />
      {!live && <Done state={off} />}
      {live ? (
        <p className="form-note">
          켜진 링크가 있어요. {formatShowTime(live.createdAt)}에 {live.createdBy.name}님이 만들었어요.
        </p>
      ) : (
        <p className="form-note">
          가입 링크를 받은 사람은 STAGE 계정으로 로그인한 뒤 부원으로 들어와요. 켜진 링크는 동아리마다 하나예요.
        </p>
      )}
      {fresh ? <FreshLink token={fresh} /> : live && (
        <p className="form-note">링크 주소는 만들 때 한 번만 보여요. 주소를 잃어버렸다면 새 링크를 만들어 주세요.</p>
      )}

      {confirming === "new" ? (
        <div className="confirm">
          <p className="form-note">새 링크를 만들면 지금 켜진 링크는 꺼지고, 그 링크로는 더 들어올 수 없어요.</p>
          <div className="member-actions">
            <form action={createAction}>
              <button type="submit" className="button" disabled={pending} autoFocus>
                {creating ? "만드는 중" : "새 링크 만들기"}
              </button>
            </form>
            <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
              취소
            </button>
          </div>
        </div>
      ) : confirming === "off" ? (
        <div className="confirm">
          <p className="form-note">가입 링크를 끌까요? 끄면 그 링크로는 들어올 수 없어요. 이미 들어온 부원은 그대로예요.</p>
          <div className="member-actions">
            <form action={disableAction}>
              <button type="submit" className="button button-danger" disabled={pending} autoFocus>
                {disabling ? "끄는 중" : "링크 끄기"}
              </button>
            </form>
            <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
              취소
            </button>
          </div>
        </div>
      ) : live ? (
        <div className="member-actions">
          <button type="button" className="button" onClick={() => setConfirming("new")} disabled={pending}>
            새 링크 만들기
          </button>
          <button type="button" className="link-button" onClick={() => setConfirming("off")} disabled={pending}>
            링크 끄기
          </button>
        </div>
      ) : (
        <form action={createAction}>
          <button type="submit" className="button" disabled={pending}>
            {creating ? "만드는 중" : "가입 링크 만들기"}
          </button>
        </form>
      )}
    </div>
  );
}

// The address of a link just made. It exists only in this browser's memory: a reload loses it.
function FreshLink({ token }: { token: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | undefined>(undefined);
  const url = `${window.location.origin}/join/${token}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <div className="field">
      <label htmlFor="join-link-url">새 가입 링크 주소</label>
      <input id="join-link-url" readOnly value={url} className="email" onFocus={(event) => event.currentTarget.select()} />
      <span className="field-hint">
        이 주소는 지금만 보여요. 복사해서 들어올 사람들에게 보내 주세요.
      </span>
      <div className="member-actions">
        <button type="button" className="button button-quiet" onClick={copy}>주소 복사</button>
        {copied === "yes" && <span role="status">복사했어요.</span>}
        {copied === "no" && <span role="status">복사하지 못했어요. 주소 칸을 눌러 직접 복사해 주세요.</span>}
      </div>
    </div>
  );
}
