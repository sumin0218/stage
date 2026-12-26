import type { ReactNode } from "react";

export function StageCover({ studio, online, message, children }: {
  studio: boolean;
  online: boolean;
  message?: string;
  children?: ReactNode;
}) {
  return (
    <main data-studio={studio}>
      <header><strong>STAGE</strong><span>{studio ? "STUDIO" : "LIVE"}</span></header>
      <section>
        <div className="equalizer" aria-hidden="true">
          {[2,4,7,3,5,8,6,3,2,6,9,4,2,5,7,3,1].map((height, i) =>
            <i key={i} style={{ height: height * 9 + "%" }} />)}
        </div>
        <h1>{studio ? "공연 스튜디오" : "다가오는 공연"}</h1>
        <p>{message ?? (studio ? "아직 등록한 공연이 없어요." : "아직 공개된 공연이 없어요.")}</p>
        {children}
      </section>
      <footer><span>STAGE / {studio ? "02" : "01"}</span>
        <span data-online={online}>{online ? "API 연결됨" : "API 연결 확인 필요"}</span>
      </footer>
    </main>
  );
}
