"use client";

import { accentTones } from "@stage/ui";
import type { CSSProperties } from "react";
import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Choices, Done, Notice, Submit, TextArea } from "../../form-parts";
import { updateShowPage } from "./actions";

export interface ShowPageValues {
  theme: string;
  accentColor: string;
  description: string;
  venueGuide: string;
  notice: string;
}

const themeChoices = [
  { value: "UNDERGROUND", label: "언더그라운드", hint: "어두운 배경에 공연의 포인트 컬러를 더해요." },
];

// No accent leaves the color picked by the show, as the show cards have it until now.
const accentChoices = [
  { value: "", label: "자동" },
  ...accentTones.map(({ color, name }) => ({
    value: color,
    label: (
      <>
        <span className="swatch" style={{ "--swatch": color } as CSSProperties} aria-hidden="true" />
        <span className="sr-only">{name}</span>
      </>
    ),
  })),
];

// UC-07 step 1: the theme, accent, introduction, venue guide and notice of the show page. What the
// user typed comes back in state.values after a failure and wins over initial.
export function ShowPageForm({ showId, initial, published }: { showId: string; initial: ShowPageValues; published: boolean }) {
  const [state, action, pending] = useActionState(updateShowPage.bind(null, showId), {} as FormState);
  const value = (name: keyof ShowPageValues) => state.values?.[name] ?? initial[name];
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      {published && <p className="form-note">공개한 공연이에요. 저장하면 관객 화면에 바로 반영돼요.</p>}
      <Choices legend="테마" name="theme" choices={themeChoices} required defaultValue={value("theme")} error={state.fields?.theme} />
      <Choices
        legend="포인트 컬러" name="accentColor" choices={accentChoices} columns={2} defaultValue={value("accentColor")}
        hint="공연 카드와 공연 페이지의 색이에요. 자동이면 공연마다 정해진 색을 써요." error={state.fields?.accentColor}
      />
      <TextArea
        label="공연 소개" optional name="description" rows={5} maxLength={5000}
        defaultValue={value("description")} error={state.fields?.description}
      />
      <TextArea
        label="공연장 안내" optional name="venueGuide" rows={3} maxLength={2000}
        hint="찾아오는 길, 교통편, 입장 위치를 적어요." defaultValue={value("venueGuide")} error={state.fields?.venueGuide}
      />
      <TextArea
        label="유의사항" optional name="notice" rows={3} maxLength={2000}
        defaultValue={value("notice")} error={state.fields?.notice}
      />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}
