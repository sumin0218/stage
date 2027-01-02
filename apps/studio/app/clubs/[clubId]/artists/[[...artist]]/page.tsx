import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Brand, Mascot } from "@stage/ui";
import { callApi, type Club, type ClubMemberList, type Me, type StudioArtist } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { isOfficer } from "../../../../../lib/roles";
import { changeArtist } from "../actions";
import { Arrow, Directory, StudioIcon, StudioQuickFind } from "../directory";
import { ArtistForm, DeleteForm, PhotoForm } from "../forms";
import { artistHref, readArtistQuery, type RouteQuery } from "../location";
import "../artist.css";

export const metadata = { title: "아티스트 관리 | STAGE Studio" };
export const dynamic = "force-dynamic";

function Avatar({ account }: { account?: Me["account"] }) {
  return <span className="artist-avatar" aria-label="내 프로필">
    {account?.photoUrl ? <Image unoptimized width={36} height={36} src={account.photoUrl} alt="" /> : account?.name.slice(0, 1) || "내"}
  </span>;
}

function ArtistFrame({ title, back, clubHref, account, children }: {
  title: string; back: string; clubHref: string; account?: Me["account"]; children: ReactNode;
}) {
  return (
    <main className="artist-screen">
      <div className="artist-desktop">
        <div className="artist-desktop-inner">
          <Link href="/" className="artist-brand" aria-label="STAGE STUDIO 홈"><Brand app="studio" /></Link>
          <StudioQuickFind links={[
            { href: "/#my-shows", label: "내 공연" }, { href: clubHref, label: "내 동아리" },
            { href: `${clubHref}/artists`, label: "아티스트 관리" },
          ]} />
          <nav aria-label="스튜디오 메뉴">
            <Link href="/#my-shows"><StudioIcon name="shows" />내 공연</Link>
            <Link href={clubHref}><StudioIcon name="club" />동아리</Link>
            <span><StudioIcon name="bell" />알림</span>
            <Avatar account={account} />
          </nav>
        </div>
      </div>
      <header className="artist-header">
        <Link href={back} aria-label="뒤로"><Arrow back /></Link><h1>{title}</h1>
        {["아티스트 등록", "게스트 프로필", "삭제 확인"].includes(title)
          ? <span className="app-pill app-pill-studio">STUDIO</span>
          : <Avatar account={account} />}
      </header>
      {children}
    </main>
  );
}

export default async function ArtistsPage({ params, searchParams }: {
  params: Promise<{ clubId: string; artist?: string[] }>;
  searchParams: Promise<RouteQuery>;
}) {
  const [{ clubId, artist: parts = [] }, search] = await Promise.all([params, searchParams]);
  const [artistId, subpage] = parts;
  if (parts.length > 2 || (subpage && subpage !== "delete") || (artistId === "new" && subpage)) notFound();
  const token = await requireToken();
  const query = readArtistQuery(search);
  const clubHref = `/clubs/${encodeURIComponent(clubId)}`;
  const path = `${clubHref}/artists`;
  const listHref = artistHref(path, query);
  const entryHref = query.show ? `/shows/${encodeURIComponent(query.show)}/participants` : clubHref;
  const [me, club, artists] = await Promise.all([
    callApi<Me>("GET", "/studio/me", { token }),
    callApi<Club>("GET", `/studio${clubHref}`, { token }),
    callApi<StudioArtist[]>("GET", `/studio${path}`, { token }),
  ]);
  for (const response of [me, club, artists]) leaveIfSignedOut(response);
  if ((!club.ok && club.problem.code === "NOT_FOUND") || (!artists.ok && artists.problem.code === "VALIDATION_FAILED")) notFound();
  const account = me.ok ? me.data.account : undefined;
  const canEdit = me.ok && isOfficer(me.data.clubs.find((member) => member.clubId === clubId)?.role);

  if (!club.ok || !artists.ok) {
    const forbidden = (!club.ok && club.problem.code === "FORBIDDEN") || (!artists.ok && artists.problem.code === "FORBIDDEN");
    return <ArtistFrame title="아티스트 관리" back={entryHref} clubHref={clubHref} account={account}>
      <section className="artist-directory"><p role="alert">{forbidden ? "소속 동아리의 아티스트만 볼 수 있어요." : "아티스트 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}</p>
        {!forbidden && <Link href={listHref} className="artist-text">다시 시도</Link>}
      </section>
    </ArtistFrame>;
  }

  if (!artistId) return <ArtistFrame title="아티스트 관리" back={entryHref} clubHref={clubHref} account={account}>
    <Suspense><Directory artists={artists.data} path={path} clubName={club.data.name} canEdit={canEdit} /></Suspense>
  </ArtistFrame>;

  const isNew = artistId === "new";
  const artist = isNew ? undefined : artists.data.find((item) => item.artistId === artistId);
  if (!isNew && !artist) notFound();
  const profileHref = artistHref(`${path}/${encodeURIComponent(artistId)}`, query);
  if (!canEdit && (isNew || subpage)) return <ArtistFrame title="아티스트 관리" back={listHref} clubHref={clubHref} account={account}>
    <p className="artist-directory" role="alert">동아리 임원진만 아티스트를 관리할 수 있어요.</p>
  </ArtistFrame>;

  if (artist && subpage) return <ArtistFrame title="삭제 확인" back={profileHref} clubHref={clubHref} account={account}>
    <section className="artist-confirm">
      <div className="artist-editor-eyebrow">STAGE STUDIO / 동아리</div>
      <h2>{artist.name} 프로필을 삭제할까요?</h2><p>이 작업은 되돌릴 수 없어요.</p>
      <div className="artist-delete-art"><Mascot name="mic" /></div>
      <DeleteForm action={changeArtist.bind(null, clubId, artistId, query, "delete")} cancel={profileHref} />
    </section>
  </ArtistFrame>;

  if (artist && !canEdit) return <ArtistFrame title="아티스트" back={listHref} clubHref={clubHref} account={account}>
    <section className="artist-confirm">
      <h2>{artist.name}</h2>
      {artist.photoUrl && <Image unoptimized width={420} height={420} className="artist-photo" src={artist.photoUrl} alt="아티스트 사진" />}
      <dl>
        <dt>주소 이름</dt><dd>{artist.slug}</dd>
        <dt>계정</dt><dd>{artist.account?.name ?? "외부 게스트"}</dd>
        {artist.bio && <><dt>소개</dt><dd className="artist-bio">{artist.bio}</dd></>}
      </dl>
    </section>
  </ArtistFrame>;

  const members = await callApi<ClubMemberList>("GET", `/studio${clubHref}/members`, { token });
  leaveIfSignedOut(members);
  const title = isNew ? "아티스트 등록" : artist?.account ? "연결된 아티스트 프로필 편집" : "게스트 프로필";
  return <ArtistFrame title={title} back={listHref} clubHref={clubHref} account={account}>
    <div className="artist-editor">
      <section>
        {!artist?.account && <div className="artist-editor-eyebrow">STAGE STUDIO / 동아리</div>}
        <h2>{isNew ? "새 아티스트" : artist?.account ? artist.name : "외부 게스트"}</h2>
        <p>{artist?.account ? `${artist.account.name} 계정에 연결됨` : isNew ? "공연에 표시할 이름으로 등록해 주세요." : "계정 연결 없이 직접 관리해요."}</p>
        {artist?.photoUrl && <Image unoptimized width={420} height={420} className="artist-photo" src={artist.photoUrl} alt="아티스트 사진" />}
        {artist && !artist.account && <PhotoForm hasPhoto={Boolean(artist.photoUrl)}
          upload={changeArtist.bind(null, clubId, artistId, query, "upload")}
          remove={changeArtist.bind(null, clubId, artistId, query, "remove-photo")} />}
      </section>
      <section>
        {members.ok ? <ArtistForm action={changeArtist.bind(null, clubId, artist?.artistId ?? null, query, isNew ? "create" : "update")}
          artist={artist} members={members.data.items} cancel={listHref} />
          : <p role="alert">부원 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>}
        {artist && <Link className="artist-text" href={artistHref(`${path}/${encodeURIComponent(artistId)}/delete`, query)}>삭제</Link>}
      </section>
    </div>
  </ArtistFrame>;
}
