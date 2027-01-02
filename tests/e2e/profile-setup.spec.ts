import { expect, test } from "@playwright/test";
import { alertWith, formatPhone, noSideScroll, password, signUp, studio, textedCode, uniquePhone } from "./helpers";

// 보완 필요 (ADR 0018): an account made while texts could not be sent has no phone. Login asks it to
// finish the profile; it can put that off, and saving a verified phone sends it on.
test("D49: an account without a phone finishes its profile after login", async ({ page }) => {
  const account = await signUp("보완 운영진", "setup", { phone: false });

  await page.goto(`${studio}/login`);
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/profile-setup\?next=/);
  await expect(page.getByRole("heading", { name: "프로필 설정" })).toBeVisible();
  await expect(page.getByLabel("본명")).toHaveValue(account.name);
  await expect(page.getByLabel("생년월일")).toHaveValue("2000-01-01");
  await noSideScroll(page);

  // It can go on without finishing.
  await page.getByRole("link", { name: "나중에 하기" }).click();
  await expect(page.getByText(`${account.name}님, 반가워요!`)).toBeVisible();

  // Saving asks for a verified phone first.
  await page.goto(`${studio}/profile-setup`);
  await page.getByRole("button", { name: "저장" }).click();
  await expect(alertWith(page, "입력한 내용을 확인해 주세요.")).toBeVisible();
  await expect(page.getByText("휴대전화 번호를 인증해 주세요.")).toBeVisible();

  const phone = uniquePhone();
  await page.getByLabel("휴대전화 번호").fill(formatPhone(phone));
  await page.getByRole("button", { name: "인증", exact: true }).click();
  await page.getByLabel("인증번호").fill(await textedCode(phone));
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByText("인증한 번호입니다")).toBeVisible();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText(`${account.name}님, 반가워요!`)).toBeVisible();

  // Finished, the page sends the account on, and login goes straight home.
  await page.goto(`${studio}/profile-setup`);
  await expect(page.getByText(`${account.name}님, 반가워요!`)).toBeVisible();
});
