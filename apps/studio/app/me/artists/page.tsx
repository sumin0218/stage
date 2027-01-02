import { callApi, type Me, type MyArtist } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { LocalHead, StudioHead } from "../../ui/studio-head";
import { MyArtistSection } from "./form";
import "../../account-frame.css";
import "../me.css";

export const metadata = { title: "아티스트 공개 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S087 아티스트 공개: the artist profiles linked to this account, a club each (R41), and what the audience
// sees of them (R45, 정할 것 12). The mockup shows one profile; a member of two clubs sees one after the
// other. The mockup has no field for the bio and the Instagram handle, so they sit above the consents
// (정할 것 20: the member writes them on the artist profile).
export default async function MyArtistsPage() {
  const token = await requireToken();
  const [artistsResult, meResult] = await Promise.all([
    callApi<MyArtist[]>("GET", "/studio/me/artists", { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  leaveIfSignedOut(artistsResult);
  leaveIfSignedOut(meResult);
  const me = meResult.ok ? meResult.data : undefined;
  return (
    <div className="s-app s-me">
      <StudioHead me={me} />
      <LocalHead title="아티스트 공개" back="/me" end={<b className="s-tag s-local-tag" aria-hidden="true">STUDIO</b>} />
      <main className="s-mp s-artists">
        {!artistsResult.ok ? (
          <p role="alert" className="s-notice">아티스트 프로필을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.</p>
        ) : artistsResult.data.length === 0 ? (
          <div className="s-mp-head">
            <h2 className="s-artists-title">공개 범위</h2>
            <p>내 계정에 연결된 아티스트 프로필이 없습니다.</p>
            <p className="s-mp-empty">동아리 임원진이 공연 참여자에서 아티스트 프로필에 내 계정을 연결하면 여기에서 공개 범위를 정합니다.</p>
          </div>
        ) : (
          artistsResult.data.map((artist, index) => <MyArtistSection key={artist.artistId} artist={artist} first={index === 0} />)
        )}
      </main>
    </div>
  );
}
