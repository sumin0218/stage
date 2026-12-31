"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { FormState } from "../../../lib/messages";
import { Icon } from "../../ui/icons";
import { publishShow } from "./actions";

// 관객 미리보기 and 공개하기 (S115, S207). 공개하기 is off until every condition is in; publishing draws
// the page again as 공연 개요 (S119). Without the right to publish, only the preview is there.
export function ReadyActions({ showId, previewHref, canPublish, ready, hint }: {
  showId: string;
  previewHref: string;
  canPublish: boolean;
  ready: boolean;
  hint: string;
}) {
  const [state, action, pending] = useActionState<FormState>(async () => publishShow(showId), {});
  return (
    <>
      <div className="s-act">
        <Link href={previewHref} className="s-btn-gray"><Icon name="eye" size={16} stroke={1.9} />관객 미리보기</Link>
        {canPublish && (
          <form action={action}>
            <button type="submit" className="s-btn" disabled={!ready || pending}>{pending ? "공개하는 중…" : "공개하기"}</button>
          </form>
        )}
      </div>
      {state.error
        ? <p role="alert" className="s-hint" data-tone="error">{state.error}</p>
        : <p className="s-hint">{hint}</p>}
    </>
  );
}

// 링크 복사 in the link bar of a published show.
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState<"done" | "failed">();
  return (
    <>
      <button type="button" className="s-btn" onClick={() => {
        navigator.clipboard.writeText(url).then(() => setCopied("done"), () => setCopied("failed"));
      }}>
        <Icon name="copy" size={16} stroke={1.9} />링크 복사
      </button>
      <span role="status" className="sr-only">{copied === "done" ? "공연 링크를 복사했습니다." : copied === "failed" ? "복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요." : ""}</span>
    </>
  );
}

export interface RowItem {
  label: string;
  detail: string;
  value?: string;
  href?: string;
  // Why the row does not open yet, said under the rows when it is pressed.
  locked?: string;
}

// Rows that open a screen. A row whose screen is not built yet, or not open before publishing, is drawn
// muted with a lock and says why when pressed (screens.md, S121 열리는 때).
export function Rows({ rows }: { rows: RowItem[] }) {
  const [said, setSaid] = useState("");
  return (
    <>
      <div className="s-rows">
        {rows.map((row) => {
          const inner = (
            <>
              <span className="s-row-l"><b>{row.label}</b><small>{row.detail}</small></span>
              <span className="s-row-r">{row.value ?? ""}</span>
              <Icon name={row.locked ? "lock" : "chevron"} size={16} stroke={1.9} />
            </>
          );
          if (row.locked || !row.href) {
            return (
              <button key={row.label} type="button" className="s-row" aria-disabled="true"
                onClick={() => setSaid(`${row.label}: ${row.locked ?? "준비 중입니다."}`)}>
                {inner}
              </button>
            );
          }
          return <Link key={row.label} href={row.href} className="s-row">{inner}</Link>;
        })}
      </div>
      {said && <p role="status" className="s-hint">{said}</p>}
    </>
  );
}
