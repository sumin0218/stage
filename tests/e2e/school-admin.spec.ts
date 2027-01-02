import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { callApi, logIn, noSideScroll, stageAdmin, studio, testCampus, testSchool } from "./helpers";

// UC-41 step 5 in the STAGE ADMIN frame: from a campus on the school detail an admin opens its
// department list, adds a department a student asked for, fixes its name and takes it off (R63, ADR
// 0017). It works on the made-up test school, so the seeded lists stay as they are. Needs a migrated
// database and the built API (docs/operations/README.md, e2e).

const hex = () => randomBytes(4).toString("hex");

test("UC-41: a STAGE admin adds, renames and removes a campus department", async ({ page }) => {
  const admin = await stageAdmin();
  const campusId = await testCampus(admin.token);
  const [campus] = (await (await callApi("GET", `/studio/campuses?emailDomain=${testSchool.emailDomain}`, admin.token)).json()) as {
    campusId: string;
    schoolId: string;
  }[];
  expect(campus?.campusId).toBe(campusId);

  await logIn(page, admin.account);
  await page.goto(`${studio}/admin/schools/${campus!.schoolId}`);
  const fold = page.locator("details.a-fold").first();
  await expect(fold.locator("summary")).toContainText("학과");
  await fold.locator("summary").click();
  await fold.getByRole("link", { name: /학과 목록/ }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/schools/${campus!.schoolId}/campuses/${campusId}$`));
  await expect(page.getByRole("heading", { name: testSchool.name, level: 2 })).toBeVisible();

  // Spaces are tidied the way the seed stores names.
  const tag = hex();
  const name = `E2E 실용음악과 ${tag}`;
  const add = page.getByRole("form", { name: "학과 더하기" });
  await add.getByLabel("학과 이름").fill(`  E2E  실용음악과 ${tag} `);
  await add.getByRole("button", { name: "저장" }).click();
  await expect(add.getByRole("status")).toHaveText(`학과를 더했습니다: ${name}`);
  await add.getByLabel("학과 이름").fill(name);
  await add.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "이 캠퍼스에 같은 이름의 학과가 있습니다." })).toBeVisible();

  // Search, then rename to a name with a slash, which the API gets as %2F.
  const search = page.getByRole("searchbox", { name: "검색" });
  await search.fill(tag);
  await search.press("Enter");
  await expect(page).toHaveURL(new RegExp(`\\?q=${tag}$`));
  const row = page.locator("details.a-fold").filter({ has: page.locator("summary", { hasText: name }) });
  await expect(row).toHaveCount(1);
  await row.locator("summary").click();
  const renamed = `E2E 실용음악과/보컬 ${tag}`;
  const rename = row.getByRole("form", { name: `${name} 고치기` });
  await rename.getByLabel("학과 이름").fill(renamed);
  await rename.getByRole("button", { name: "저장" }).click();
  const renamedRow = page.locator("details.a-fold").filter({ has: page.locator("summary", { hasText: renamed }) });
  await expect(renamedRow).toHaveCount(1);
  await noSideScroll(page);

  // Taking it off leaves the search empty, and the account route no longer lists it.
  await renamedRow.locator("summary").click();
  await renamedRow.getByRole("button", { name: "이 학과 빼기" }).click();
  await expect(page.getByText("찾는 학과가 없습니다. 아래에서 더해 주세요.")).toBeVisible();
  const listed = (await (await callApi("GET", `/studio/campuses/${campusId}/departments`, admin.token)).json()) as { name: string }[];
  expect(listed.some((department) => department.name.includes(tag))).toBe(false);
});
