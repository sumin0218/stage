"use client";

import { useActionState, useState, useTransition } from "react";
import type { FormState } from "../../lib/messages";
import { Icon } from "../ui/icons";

// The dashed 이미지 선택 of S085, also under the artist picture of S087. Choosing a file sends it at once.
// 사진 지우기 is not in the mockup: without it a picture once put up could never be taken away again. It
// asks once more first.
export function PhotoPicker({ change, hasPhoto, what }: {
  change: (previous: FormState, input: FormData | "remove") => Promise<FormState>;
  hasPhoto: boolean;
  what: string;
}) {
  const [state, action, pending] = useActionState(change, {});
  const [, startTransition] = useTransition();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <form action={action} className="s-upload-form">
        <label className="s-upload" aria-busy={pending || undefined}>
          <Icon name="plus" size={18} stroke={1.9} />
          {pending ? "처리하는 중…" : "이미지 선택"}
          <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" disabled={pending} aria-label={`${what} 선택`}
            onChange={(event) => {
              if (event.currentTarget.files?.length) event.currentTarget.form?.requestSubmit();
            }} />
        </label>
      </form>
      {(state.error || state.done || hasPhoto) && (
        <div className="s-upload-more">
          {state.error && <p role="alert" data-tone="error">{state.error}</p>}
          {state.done && <p role="status" data-tone="done">{state.done}</p>}
          {hasPhoto && !asking && (
            <button type="button" disabled={pending} onClick={() => setAsking(true)}>사진 지우기</button>
          )}
          {hasPhoto && asking && (
            <span role="group" aria-label="사진 지우기 확인">
              <button type="button" onClick={() => setAsking(false)}>취소</button>{" "}
              <button type="button" onClick={() => { setAsking(false); startTransition(() => action("remove")); }}>{what} 지우기</button>
            </span>
          )}
        </div>
      )}
    </>
  );
}
