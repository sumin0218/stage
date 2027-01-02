import Link from "next/link";
import { callApi, type Me, type MyArtist } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { Icon } from "../ui/icons";
import { LocalHead, StudioHead } from "../ui/studio-head";
import { MeLogout } from "./logout";
import "./me.css";

export const metadata = { title: "마이 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S083 마이 (STAGE-All-v6 x6Mine): the pass with the picture, the name and 프로필 수정, the two big
// tiles, the quiet list, the way to LIVE and 로그아웃. 설정 (S192, #143) and 계정과 보안 (#136) are not
// built yet, so their rows are drawn and say so. 아티스트 공개 (S087) is not in the mockup's list: without
// a row no one could reach it, so it shows for an account with a linked artist profile.
export default async function MePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const token = await requireToken();
  const [meResult, artistsResult] = await Promise.all([
    callApi<Me>("GET", "/studio/me", { token }),
    callApi<MyArtist[]>("GET", "/studio/me/artists", { token }),
  ]);
  leaveIfSignedOut(meResult);
  leaveIfSignedOut(artistsResult);
  const me = meResult.ok ? meResult.data : undefined;
  const artists = artistsResult.ok ? artistsResult.data : [];
  const saved = (await searchParams).saved === "profile";
  const live = process.env.STAGE_LIVE_URL ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  const name = me?.account.name ?? "";
  return (
    <div className="s-app s-me">
      <StudioHead me={me} />
      <LocalHead title="마이" back="/" />
      <main className="s-mine-page">
        {!me && <p role="alert" className="s-notice">계정 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.</p>}
        {saved && <p role="status" className="s-mine-done">프로필을 저장했습니다.</p>}
        <div className="s-mine">
          <section className="s-pass" aria-label="내 프로필">
            <i className="s-pass-slot" aria-hidden="true" />
            <div className="s-pass-id">
              <span className="s-pass-pic">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
                {me?.account.photoUrl ? <img src={me.account.photoUrl} alt="" /> : <b aria-hidden="true">{name.slice(0, 1)}</b>}
              </span>
              <div className="s-pass-name">
                <h1>{name}</h1>
                <p>{me?.account.email}</p>
              </div>
              <Link href="/me/profile" className="s-pass-edit">프로필 수정</Link>
            </div>
          </section>
          <nav className="s-mine-hub" aria-label="바로가기">
            <Link href="/#my-shows" className="s-hub s-hub-lead">
              <span className="s-ico"><Icon name="microphone" size={24} stroke={1.9} /></span>
              <div>내 공연<small>공연 준비와 운영</small></div>
              <Icon name="next" size={16} />
            </Link>
            <Link href="/#my-clubs" className="s-hub">
              <span className="s-ico"><Icon name="group" size={20} stroke={1.9} /></span>
              <div>동아리<small>내가 속한 동아리</small></div>
              <Icon name="next" size={16} />
            </Link>
          </nav>
          <div className="s-mine-list">
            {artists.length > 0 && (
              <Link href="/me/artists" className="s-quiet">
                <span className="s-ico"><Icon name="eye" size={20} stroke={1.9} /></span>
                <div>아티스트 공개<small>{artists.length === 1 ? artists[0]!.name : `연결된 프로필 ${artists.length}개`} · 공개 범위</small></div>
                <Icon name="next" size={16} />
              </Link>
            )}
            <span className="s-quiet" aria-disabled="true" title="설정은 준비 중입니다">
              <span className="s-ico"><Icon name="gear" size={20} stroke={1.9} /></span>
              <div>설정<small>약관 및 안내</small></div>
              <Icon name="next" size={16} />
            </span>
            <span className="s-quiet" aria-disabled="true" title="계정과 보안은 준비 중입니다">
              <span className="s-ico"><Icon name="shield" size={20} stroke={1.9} /></span>
              <div>계정과 보안<small>로그인 정보 · 회원 탈퇴</small></div>
              <Icon name="next" size={16} />
            </span>
          </div>
          {live && (
            <a href={live} className="s-door">
              <div>LIVE로 전환</div>
              <Icon name="next" size={16} />
            </a>
          )}
          <MeLogout />
        </div>
      </main>
    </div>
  );
}
