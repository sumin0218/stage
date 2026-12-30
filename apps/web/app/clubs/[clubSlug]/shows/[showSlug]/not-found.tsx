import { Mascot } from "@stage/ui";
import Link from "next/link";

export default function MissingProgram() {
  return (
    <main className="page page-narrow">
      <Mascot name="speaker" />
      <h1>공연을 찾을 수 없어요</h1>
      <p>아직 공개되지 않았거나 주소가 바뀌었어요. 초대받은 링크를 확인해 주세요.</p>
      <Link href="/" className="button">LIVE 홈</Link>
    </main>
  );
}
