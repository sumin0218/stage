import { callApi, type ClubMember, type ClubMemberList, type StudioArtist } from "../../../../lib/api";
import { leaveIfSignedOut } from "../../../../lib/auth";
import { readLineup, readParticipants } from "../data";
import { ShowFrame, ShowRefused } from "../frame";
import { loadShow } from "../load";
import { Crew, type CrewPerson, type PoolArtist } from "./crew";

export const metadata = { title: "참여자 | STAGE Studio" };
export const dynamic = "force-dynamic";

// The 참여자 tab (S116, UC-03, UC-05): the lineup, the club's artists to put in it, new artists, and the
// lead and the staff. Officers change all of it and the president also changes the lead (R38); others
// of the show see it read-only. The API checks the role again on every request.
export default async function ParticipantsTab({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const load = await loadShow(showId);
  if (!load.ok) return <ShowRefused forbidden={load.forbidden} me={load.me} />;
  const { context } = load;
  const { show, club, officer, ended, token, me, roles } = context;
  const clubPath = `/studio/clubs/${encodeURIComponent(show.clubId)}`;
  const [lineup, participants, artists, members] = await Promise.all([
    readLineup(context),
    readParticipants(context),
    callApi<StudioArtist[]>("GET", `${clubPath}/artists`, { token }),
    callApi<ClubMemberList>("GET", `${clubPath}/members`, { token }),
  ]);
  for (const result of [artists, members]) leaveIfSignedOut(result);
  const clubArtists = artists.ok ? artists.data : [];
  const clubMembers = members.ok ? members.data.items : [];

  // Officers are staff in every show (R55). The participant list is for officers; others see the
  // officers from the member list.
  const officers: CrewPerson[] = (participants
    ? participants.filter((person) => person.clubRole !== "MEMBER").map((person) => ({ accountId: person.accountId, name: person.name, role: person.clubRole }))
    : clubMembers.filter((member) => member.role !== "MEMBER").map((member) => ({ accountId: member.accountId, name: member.name, role: member.role })))
    .sort((a, b) => Number(b.role === "PRESIDENT") - Number(a.role === "PRESIDENT"));
  const staff: CrewPerson[] = (participants ?? [])
    .filter((person) => person.clubRole === "MEMBER" && person.roles.includes("STAFF"))
    .map((person) => ({ accountId: person.accountId, name: person.name, role: person.clubRole }));
  const leadPerson = participants?.find((person) => person.roles.includes("LEAD"))
    ?? (roles.includes("LEAD") && me ? { accountId: me.account.accountId, name: me.account.name } : undefined);

  const linked = new Set(clubArtists.flatMap((artist) => (artist.account ? [artist.account.accountId] : [])));
  const artistPage = (artistId: string) =>
    `/clubs/${encodeURIComponent(show.clubId)}/artists/${encodeURIComponent(artistId)}?show=${encodeURIComponent(show.showId)}`;
  const pool: PoolArtist[] = clubArtists.map((artist) => ({
    artistId: artist.artistId,
    name: artist.name,
    real: artist.account?.name ?? null,
    href: artistPage(artist.artistId),
  }));
  const person = (member: ClubMember): CrewPerson => ({ accountId: member.accountId, name: member.name, role: member.role });

  return (
    <ShowFrame context={context} tab="people">
      <Crew
        showId={show.showId}
        clubId={show.clubId}
        clubName={club?.name ?? ""}
        manage={officer && !ended}
        president={club?.role === "PRESIDENT" && !ended}
        lineup={(lineup ?? []).map((artist) => ({
          artistId: artist.artistId,
          name: artist.name,
          sub: artist.account ? `${artist.account.name} 계정 · 아티스트 역할` : "외부 아티스트",
        }))}
        pool={pool}
        unlinked={clubMembers.filter((member) => !linked.has(member.accountId)).map(person)}
        lead={leadPerson ? { accountId: leadPerson.accountId, name: leadPerson.name } : undefined}
        leadCandidates={clubMembers.filter((member) => member.accountId !== leadPerson?.accountId).map(person)}
        officers={officers}
        staff={participants ? staff : undefined}
        scouts={clubMembers.filter((member) => member.role === "MEMBER" && !staff.some((added) => added.accountId === member.accountId)).map(person)}
        readNote={ended ? "종료된 공연은 바꿀 수 없습니다." : officer ? undefined : "라인업과 스태프는 임원진이 정합니다."}
      />
    </ShowFrame>
  );
}
