import { ColorCard } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Club, type ClubMember, type Me } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { LogoutButton } from "../../../../logout-button";
import { Crumbs, Shell } from "../../../../shell";
import { ShowCreateForm } from "./show-create-form";

export const metadata = { title: "공연 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-04. Only the president makes a show (D9) and names its lead from the members of the club; the
// president is the default. The club and the account's role are read first so anyone else learns it
// before filling in the form; the API checks the role and the lead again when the show is made.
export default async function NewShowPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const token = await requireToken();
  const [club, me, members] = await Promise.all([
    callApi<Club>("GET", `/studio/clubs/${encodeURIComponent(clubId)}`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
    callApi<ClubMember[]>("GET", `/studio/clubs/${encodeURIComponent(clubId)}/members`, { token }),
  ]);
  for (const result of [club, me, members]) leaveIfSignedOut(result);
  const president = me.ok && me.data.clubs.some((mine) => mine.clubId === clubId && mine.role === "PRESIDENT");
  if (!club.ok || !president) {
    if (!club.ok && (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED")) notFound();
    const refused = club.ok || club.problem.code === "FORBIDDEN";
    return (
      <Shell actions={<LogoutButton />} width="form">
        <div className="page-head">
          <h1>공연 만들기</h1>
          <p className="lead">
            {refused
              ? "동아리 대표만 공연을 만들 수 있어요. 공연이 필요하면 대표에게 요청하세요."
              : "지금은 동아리를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
          </p>
        </div>
        <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }
  const clubPath = `/clubs/${encodeURIComponent(club.data.clubId)}`;
  const meId = me.ok ? me.data.account.accountId : "";
  // The president comes first and is chosen to begin with. Without the member list the form offers the
  // president only, which is what the API does when no lead is named.
  const leads = members.ok
    ? [...members.data].sort((a, b) => Number(b.accountId === meId) - Number(a.accountId === meId))
      .map((member) => ({
        value: member.accountId,
        label: member.accountId === meId ? `${member.name} (나)` : member.email ? `${member.name} · ${member.email}` : member.name,
      }))
    : [{ value: meId, label: me.ok ? `${me.data.account.name} (나)` : "나" }];
  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }, { href: clubPath, label: club.data.name }]} />
      <ColorCard tone="yellow" title="공연 만들기" mascot="mic">
        <p className="form-note">
          {club.data.name}의 공연을 작성 중 상태로 만들어요. 공연 대표는 공연마다 한 명이고, 따로 고르지 않으면 내가 맡아요.
        </p>
        <ShowCreateForm clubId={club.data.clubId} leads={leads} />
      </ColorCard>
      <p className="form-links"><Link href={clubPath}>동아리로 돌아가기</Link></p>
    </Shell>
  );
}
