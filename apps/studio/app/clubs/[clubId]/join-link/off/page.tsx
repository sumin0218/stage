import { clubGenreNames } from "@stage/ui";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { callApi, type Club, type ClubJoinLink, type Me } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { ClubCard } from "../../../../ui/club-card";
import { FlowFrame } from "../../../../ui/flow";
import { DisableForm } from "./disable-form";

export const metadata = { title: "가입 링크 끄기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S100 (UC-29): an officer turns off the club's join link after seeing which club it is. Members are
// refused the link by the API, and with no live link there is nothing to turn off, so both go back to
// the club, which says where things stand.
export default async function JoinLinkOff({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const token = await requireToken();
  const path = `/studio/clubs/${encodeURIComponent(clubId)}`;
  const back = `/clubs/${encodeURIComponent(clubId)}`;
  const [club, link, me] = await Promise.all([
    callApi<Club>("GET", path, { token }),
    callApi<ClubJoinLink>("GET", `${path}/join-link`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  for (const result of [club, link, me]) leaveIfSignedOut(result);
  if (!club.ok && (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED")) notFound();
  if (!club.ok || !link.ok) redirect(back);

  return (
    <FlowFrame me={me.ok ? me.data : undefined} title="가입 링크 끄기" back={back} tag>
      <div className="s-pair">
        <div>
          <h2 className="s-pair-title s-pair-lead">가입 링크를 끄시겠습니까?</h2>
          <p className="s-sub">공유했던 주소로 더 이상 가입할 수 없습니다.</p>
          <ClubCard
            seed={club.data.clubId} slug={club.data.slug} name={club.data.name}
            line={`${clubGenreNames[club.data.genre]} 동아리`} flush
          />
        </div>
        <div className="s-pair-end">
          <DisableForm clubId={club.data.clubId} />
          <p className="s-link-line"><Link href={back} className="s-link">돌아가기</Link></p>
        </div>
      </div>
    </FlowFrame>
  );
}
