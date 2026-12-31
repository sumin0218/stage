import Image from "next/image";
import Link from "next/link";
import { AccountHeader } from "./account-frame";
import { Icon } from "./ui/icons";
import poster from "./start-poster.webp";
import "./landing.css";

// S076: the studio before login. A sample poster, what STUDIO is for, and the way to sign up.
export function Landing() {
  const live = process.env.STAGE_LIVE_URL;
  return (
    <div className="s-app">
      <AccountHeader login="both" />
      <main className="s-landing">
        <div className="s-landing-photo">
          {/* The original file (900px, 300KB): resizing it at quality 75 visibly softens the halftone. */}
          <Image src={poster} alt="예시 공연 포스터: Spring Frequency" fill priority unoptimized />
          <div className="s-landing-caption" aria-hidden="true">
            <p className="s-landing-eyebrow">RAP IN / 03.14 SUN</p>
            <p className="s-landing-title">Spring<br />Frequency</p>
            <p className="s-landing-place">랩인 봄 정기공연 · 학생회관 대강당</p>
          </div>
        </div>
        <div className="s-landing-copy">
          <h1><span className="sr-only">공연 스튜디오 </span>우리 공연의 시작부터<br />마지막 입장까지<span className="s-landing-dot" aria-hidden="true">.</span></h1>
          <p>동아리 멤버와 공연을 준비하고, 관객에게<br />포스터와 예매 링크를 한 번에 보내세요.</p>
          <Link href="/signup" className="s-cta">무료로 시작하기 <Icon name="outward" size={17} /></Link>
          {live && (
            <a href={live} className="s-link s-landing-live">관객 페이지 둘러보기 <Icon name="next" size={16} /></a>
          )}
        </div>
      </main>
    </div>
  );
}
