import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

test.use({ actionTimeout: 12_000 });

interface MyArtist {
  artistId: string;
  bio: string | null;
  instagramHandle: string | null;
  profilePublicConsent: boolean;
  instagramPublicConsent: boolean;
}

// UC-31 on S083 마이, S087 아티스트 공개 and S084 프로필 수정: the member sets the bio, the Instagram
// handle and both consents of the profile linked to the account (R45), then edits the account profile.
// The public pamphlet's use of them is checked in the API's DB tests.
test("UC-31: a member edits the linked artist profile and the account profile from 마이", async ({ page }) => {
  test.setTimeout(120_000);
  const admin = await stageAdmin();
  const president = await signUp("정다온", "mine-president");
  const member = await signUp("이나래", "mine-member");
  const clubId = await registerClub(president, admin.token, { name: "랩인", slug: `mine-${randomBytes(4).toString("hex")}` });
  const token = await apiSession(president);
  const added = await callApi("POST", `/studio/clubs/${clubId}/members`, token, { email: member.email });
  expect(added.status).toBe(201);
  const { accountId } = (await added.json()) as { accountId: string };
  const linked = await callApi("POST", `/studio/clubs/${clubId}/artists`, token, { name: "나래", slug: "narae", accountId });
  expect(linked.status).toBe(201);
  const { artistId } = (await linked.json()) as { artistId: string };

  await logIn(page, member);
  await page.getByRole("link", { name: "마이", exact: true }).click();
  await expect(page.getByRole("heading", { name: "마이", level: 1 })).toBeVisible();
  const pass = page.locator(".s-pass");
  await expect(pass).toContainText(member.name);
  await expect(pass).toContainText(member.email);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await noSideScroll(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole("link", { name: /아티스트 공개/ }).click();
  await expect(page.getByRole("heading", { name: "공개 범위" })).toBeVisible();
  const profile = page.getByRole("region", { name: "나래 · 랩인" });
  const handle = profile.getByLabel("인스타그램 아이디");
  await profile.getByLabel("소개", { exact: true }).fill("랩인의 보컬입니다.");
  await handle.fill("na rae!");
  await profile.getByRole("button", { name: "저장", exact: true }).click();
  await expect(profile.getByText("인스타그램 아이디는 영문, 숫자, 마침표, 밑줄로 30자까지 적어 주세요.")).toBeVisible();
  await expect(handle).toHaveValue("na rae!");

  // The handle is kept without the @ and in small letters (R45).
  await handle.fill("@Na.Rae");
  await profile.getByRole("checkbox", { name: "사진과 소개 공개" }).check();
  await profile.getByRole("checkbox", { name: "인스타그램 공개" }).check();
  await profile.getByRole("button", { name: "저장", exact: true }).click();
  await expect(profile.getByRole("status").filter({ hasText: "저장했습니다." })).toBeVisible();
  await expect(handle).toHaveValue("na.rae");
  const mine = await callApi("GET", "/studio/me/artists", await apiSession(member));
  expect(mine.status).toBe(200);
  expect((await mine.json()) as MyArtist[]).toEqual([
    expect.objectContaining({
      artistId,
      bio: "랩인의 보컬입니다.",
      instagramHandle: "na.rae",
      profilePublicConsent: true,
      instagramPublicConsent: true,
    }),
  ]);
  await page.reload();
  await expect(profile.getByRole("checkbox", { name: "인스타그램 공개" })).toBeChecked();

  await page.getByRole("link", { name: "뒤로" }).click();
  await page.getByRole("link", { name: "프로필 수정" }).click();
  await expect(page.getByRole("heading", { name: "내 프로필" })).toBeVisible();
  const phone = page.getByLabel("휴대전화 번호");
  const savedPhone = await phone.inputValue();
  // A verified number opens with 변경, and a new one is saved only after its code (D49).
  await expect(phone).not.toBeEditable();
  await page.getByRole("button", { name: "변경", exact: true }).click();
  await phone.fill("010-9999-0000");
  await page.getByRole("button", { name: "프로필 저장" }).click();
  await expect(page.getByText("바꾼 휴대전화 번호를 인증해 주세요.")).toBeVisible();
  await expect(alertWith(page, "입력한 내용을 확인해 주세요.")).toBeVisible();

  await phone.fill(savedPhone);
  await page.getByLabel("본명").fill("이나라");
  await page.getByRole("button", { name: "프로필 저장" }).click();
  await expect(page).toHaveURL(`${studio}/me?saved=profile`);
  await expect(page.getByText("프로필을 저장했습니다.")).toBeVisible();
  await expect(pass).toContainText("이나라");

  // An account with no linked profile does not get the row.
  await page.context().clearCookies();
  await logIn(page, president);
  await page.goto(`${studio}/me`);
  await expect(page.locator(".s-pass")).toContainText(president.name);
  await expect(page.getByRole("link", { name: /아티스트 공개/ })).toHaveCount(0);
  expect(await (await callApi("GET", "/studio/me/artists", token)).json()).toEqual([]);
});
