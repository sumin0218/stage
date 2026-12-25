import { isApiReady } from "@stage/api-client";
import { StageCover } from "@stage/ui";

export const dynamic = "force-dynamic";

export default async function Home() {
  return <StageCover studio={false} online={await isApiReady(process.env.STAGE_API_URL)} />;
}
