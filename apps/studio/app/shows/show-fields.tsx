"use client";

import type { ReactNode } from "react";
import type { TicketingMode } from "../../lib/api";
import type { FormState } from "../../lib/messages";
import { ticketingModes } from "../../lib/labels";
import { Choices, Field } from "../form-parts";

export interface ShowFieldValues {
  name: string;
  startsAt: string;
  venueName: string;
  ticketingMode: string;
}

const modeChoices = (Object.keys(ticketingModes) as TicketingMode[]).map((value) => ({
  value,
  label: ticketingModes[value].name,
  hint: ticketingModes[value].hint,
}));

// The basic info of a show (UC-04): name, date, venue and ticketing mode. Times are Korea time.
// What the user typed comes back in state.values after a failure and wins over initial.
// children go right after the name, as the slug does when a show is made.
export function ShowFields({
  state,
  initial,
  published = false,
  children,
}: {
  state: FormState;
  children?: ReactNode;
  initial?: ShowFieldValues;
  // After publishing the mode is fixed (R10) and the date and venue cannot be cleared.
  published?: boolean;
}) {
  const value = (name: keyof ShowFieldValues) => state.values?.[name] ?? initial?.[name] ?? "";
  return (
    <>
      <Field
        label="공연 이름" name="name" required maxLength={100}
        defaultValue={value("name")} error={state.fields?.name}
      />
      {children}
      <Field
        label={published ? "일시" : "일시 (선택)"} name="startsAt" type="datetime-local" required={published}
        hint={published ? "한국 시간이에요. 공개한 공연은 일시를 비울 수 없어요." : "한국 시간이에요. 공개하기 전까지 비워 둘 수 있어요."}
        defaultValue={value("startsAt")} error={state.fields?.startsAt}
      />
      <Field
        label={published ? "공연장" : "공연장 (선택)"} name="venueName" required={published} maxLength={100}
        hint={published ? "공개한 공연은 공연장을 비울 수 없어요." : "공개하기 전까지 비워 둘 수 있어요."}
        defaultValue={value("venueName")} error={state.fields?.venueName}
      />
      <Choices
        legend="예매 방식" name="ticketingMode" choices={modeChoices} required disabled={published}
        defaultValue={value("ticketingMode")} error={state.fields?.ticketingMode}
        hint={published ? "공개한 뒤에는 예매 방식을 바꿀 수 없어요." : "공개한 뒤에는 바꿀 수 없어요."}
      />
    </>
  );
}
