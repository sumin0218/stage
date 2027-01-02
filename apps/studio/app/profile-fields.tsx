"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { admissionYears, isOldEnough, koreaToday, schoolSummary, type PickedSchool } from "../lib/profile";
import { changePhone, confirmPhoneCode, listDepartments, searchCampuses, sendPhoneCode, type CampusOption, type PhoneMode } from "./profile-actions";
import { Icon } from "./ui/icons";

// The account profile fields of S080 and profile setup (D49, D36, R51): the phone with its texted
// code, the birth date and the school picker. The phone token stays on the studio server.

export type PhoneStatus = "idle" | "sent" | "verified" | "unavailable";

// A short message at the bottom of the screen, as in the mockup.
function Toast({ message }: { message: string | undefined }) {
  if (!message) return null;
  return <div className="s-toast" role="status">{message}</div>;
}

function useToast(): [string | undefined, (message: string) => void] {
  const [toast, setToast] = useState<{ message: string; key: number }>();
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 2600);
    return () => clearTimeout(timer);
  }, [toast]);
  return [toast?.message, (message) => setToast({ message, key: Date.now() })];
}

// Seconds left until a moment, counted on this browser's clock from when the answer came.
function useCountdown(): [number, (seconds: number) => void] {
  const [deadline, setDeadline] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [deadline]);
  const left = deadline === undefined ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));
  return [left, (seconds) => {
    setNow(Date.now());
    setDeadline(Date.now() + seconds * 1000);
  }];
}

const wrongNumber = "휴대전화 번호를 010-1234-5678처럼 입력해 주세요.";

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

// Enter in a field of the phone row runs that row's button instead of sending the whole form.
function enterRuns(event: KeyboardEvent<HTMLInputElement>, run: () => void) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  run();
}

// The number, then 인증 → a box for the texted code with a three-minute timer → 인증한 번호입니다.
// verifiedPhone is a number already verified: the account's own, or one confirmed before a reload.
export function PhoneField({ mode, verifiedPhone, onStatus }: {
  mode: PhoneMode;
  verifiedPhone?: string;
  onStatus?: (status: PhoneStatus) => void;
}) {
  const labelId = useId();
  const codeLabelId = useId();
  const [status, setStatus] = useState<PhoneStatus>(verifiedPhone ? "verified" : "idle");
  const [phone, setPhone] = useState(verifiedPhone ?? "");
  const [code, setCode] = useState("");
  const [phoneError, setPhoneError] = useState<string>();
  const [codeError, setCodeError] = useState<string>();
  const [toast, showToast] = useToast();
  const [secondsLeft, startTimer] = useCountdown();
  const [pending, startTransition] = useTransition();
  const phoneInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  // Which field to focus once the answer has been drawn: the code box exists only after "sent".
  const [focus, setFocus] = useState<{ field: "phone" | "code"; round: number }>();
  useEffect(() => {
    if (focus) (focus.field === "code" ? codeInput : phoneInput).current?.focus();
  }, [focus]);
  const focusOn = (field: "phone" | "code") => setFocus({ field, round: Date.now() });

  const move = (next: PhoneStatus) => {
    setStatus(next);
    onStatus?.(next);
  };

  const send = () => {
    // A number that cannot be a mobile number is said here; the server action and the API check again.
    if (!/^01[016789][0-9]{7,8}$/.test(phone.replace(/[\s-]/g, ""))) {
      setPhoneError(wrongNumber);
      focusOn("phone");
      return;
    }
    startTransition(async () => {
      const result = await sendPhoneCode(mode, phone);
      if (!result.ok) {
        if (result.unavailable) {
          // No text can go out, so the form may finish without a number (ADR 0018). A code already
          // sent keeps its box until it expires, and can still be confirmed.
          setCodeError(undefined);
          setPhoneError(result.error);
          move("unavailable");
        } else if (status === "sent") {
          // A code already sent keeps its box; the message says why no new one came.
          setCodeError(result.error);
        } else {
          setPhoneError(result.error);
        }
        return;
      }
      setPhone(result.phone);
      setPhoneError(undefined);
      setCodeError(undefined);
      setCode("");
      startTimer(result.secondsLeft);
      move("sent");
      showToast(result.toast);
      focusOn("code");
    });
  };

  const confirm = () => {
    if (code.length !== 6) {
      setCodeError("인증번호 6자리를 입력해 주세요.");
      focusOn("code");
      return;
    }
    if (expired) return;
    startTransition(async () => {
      const result = await confirmPhoneCode(code);
      if (!result.ok) {
        setCodeError(result.error);
        if (result.restart) move("idle");
        return;
      }
      setPhone(result.phone);
      setCodeError(undefined);
      move("verified");
      showToast(result.toast);
    });
  };

  const change = () => {
    startTransition(async () => {
      await changePhone();
      setCode("");
      setCodeError(undefined);
      move("idle");
      focusOn("phone");
    });
  };

  const expired = status === "sent" && secondsLeft === 0;
  const codeOpen = status === "sent" || (status === "unavailable" && secondsLeft > 0);
  const button =
    status === "verified"
      ? { label: "변경", state: "ok", run: change }
      : { label: status === "sent" ? "재전송" : "인증", state: status === "sent" ? "sent" : undefined, run: send };

  return (
    <>
      <div className="s-label">
        <span id={labelId}>휴대전화 번호</span>
        <div className="s-phone">
          <input
            ref={phoneInput} className="s-input" type="tel" name="phone" value={phone} autoComplete="tel" maxLength={20}
            placeholder="010-0000-0000" inputMode="numeric" aria-labelledby={labelId} readOnly={status === "verified"}
            aria-invalid={phoneError ? true : undefined}
            onChange={(event) => {
              setPhone(event.target.value);
              setPhoneError(undefined);
              if (status === "unavailable") move("idle");
            }}
            onKeyDown={(event) => enterRuns(event, button.run)}
          />
          <button type="button" data-state={button.state} disabled={pending} onClick={button.run}>
            {button.label}
          </button>
        </div>
        {phoneError && <p className="s-phone-msg" role="alert">{phoneError}</p>}
      </div>
      <small>문자로 받은 인증번호로 확인합니다. 예매한 공연의 운영진이 급한 안내를 할 때 이 번호로 연락합니다.</small>
      {codeOpen && (
        <div className="s-sms-code">
          <div className="s-label">
            <span id={codeLabelId}>인증번호</span>
            <div className="s-phone">
              <input
                ref={codeInput} className="s-input" value={code} inputMode="numeric" maxLength={6} autoComplete="one-time-code"
                placeholder="6자리 숫자" aria-labelledby={codeLabelId} aria-invalid={codeError ? true : undefined}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                  setCodeError(undefined);
                }}
                onKeyDown={(event) => enterRuns(event, confirm)}
              />
              <button type="button" className="s-sms-ok" disabled={pending} onClick={confirm}>확인</button>
            </div>
          </div>
          <div className="s-sms-meta">
            <span className="s-sms-timer" aria-label={`남은 시간 ${clock(secondsLeft)}`}>{clock(secondsLeft)}</span>
            <button type="button" className="s-sms-resend" disabled={pending} onClick={send}>다시 받기</button>
          </div>
          {(codeError || expired) && (
            <p className="s-sms-msg" role="alert">{codeError ?? "인증번호가 만료됐습니다. 다시 받아 주세요."}</p>
          )}
        </div>
      )}
      {status === "verified" && (
        <p className="s-verified">
          <Icon name="tick" size={16} stroke={1.9} />
          <span>인증한 번호입니다</span>
        </p>
      )}
      <Toast message={toast} />
    </>
  );
}

// The birth date: from 1900-01-01 to today in Korea. Under 14 is said at once; the API checks again.
export function BirthDateField({ defaultValue, error }: { defaultValue?: string; error?: string }) {
  const [today] = useState(() => koreaToday());
  const [value, setValue] = useState(defaultValue ?? "");
  const tooYoung = value !== "" && value <= today && !isOldEnough(value, today);
  return (
    <>
      <label className="s-label">
        생년월일
        <input
          className="s-input" type="date" name="birthDate" required autoComplete="bday" min="1900-01-01" max={today}
          value={value} onChange={(event) => setValue(event.target.value)} aria-invalid={error || tooYoung ? true : undefined}
        />
      </label>
      {tooYoung && <p className="s-inline-warning" role="alert">만 14세 이상만 가입할 수 있습니다.</p>}
      {error && !tooYoung && <span className="s-field-error">{error}</span>}
    </>
  );
}

// D36: 학교 검색 → one campus → its department → 학번. The three go with the form as hidden fields,
// all or none (R51).
export function SchoolPicker({ initial }: { initial?: PickedSchool | null }) {
  const ids = { query: useId(), department: useId(), year: useId() };
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<PickedSchool | null>(initial ?? null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CampusOption[]>([]);
  const [searched, setSearched] = useState(false);
  const [campus, setCampus] = useState<CampusOption>();
  const [departments, setDepartments] = useState<string[]>([]);
  const [department, setDepartment] = useState("");
  const [year, setYear] = useState("");
  const [years] = useState(() => admissionYears());
  const searchRun = useRef(0);

  // Searches a moment after typing stops; an answer to an older query is dropped.
  useEffect(() => {
    const words = query.trim();
    const run = ++searchRun.current;
    if (!words) return;
    const timer = setTimeout(async () => {
      const found = await searchCampuses(words);
      if (run !== searchRun.current) return;
      setResults(found);
      setSearched(true);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const open = () => {
    setQuery(picked?.name ?? "");
    if (!picked) {
      setResults([]);
      setSearched(false);
    }
    setCampus(picked ? { campusId: picked.campusId, name: picked.name } : undefined);
    setDepartment(picked?.department ?? "");
    setYear(picked ? String(picked.admissionYear) : "");
    setDepartments(picked ? [picked.department] : []);
    if (picked) void listDepartments(picked.campusId).then((names) => setDepartments(names.length ? names : [picked.department]));
    dialog.current?.showModal();
  };

  const choose = async (option: CampusOption) => {
    setCampus(option);
    setDepartment("");
    setDepartments([]);
    setDepartments(await listDepartments(option.campusId));
  };

  const confirm = () => {
    if (!campus || !department || !year) return;
    setPicked({ campusId: campus.campusId, name: campus.name, department, admissionYear: Number(year) });
    dialog.current?.close();
  };

  // The dialog sits inside the form, so Enter in the search field must not send the form.
  const keepForm = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  };

  return (
    <>
      <input type="hidden" name="schoolCampusId" value={picked?.campusId ?? ""} />
      <input type="hidden" name="schoolDepartment" value={picked?.department ?? ""} />
      <input type="hidden" name="schoolAdmissionYear" value={picked ? String(picked.admissionYear) : ""} />
      <button type="button" className="s-gray" onClick={open}>{picked ? schoolSummary(picked) : "학교·학과·학번 선택"}</button>
      <dialog ref={dialog} className="s-school-chooser" aria-label="학교 및 학과 선택" onKeyDown={keepForm}>
        <div className="s-school-line">
          <h2>학교 및 학과 선택</h2>
          <button type="button" className="s-school-close" aria-label="닫기" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <label htmlFor={ids.query}>학교 검색</label>
        <input id={ids.query} type="search" placeholder="대학교 이름 검색" value={query} autoComplete="off" onChange={(event) => {
            setQuery(event.target.value);
            if (!event.target.value.trim()) {
              setResults([]);
              setSearched(false);
            }
          }}
        />
        <div className="s-school-results" role="group" aria-label="검색한 학교">
          {results.map((option) => (
            <button key={option.campusId} type="button" aria-pressed={campus?.campusId === option.campusId} onClick={() => void choose(option)}>
              {option.name}
            </button>
          ))}
          {searched && results.length === 0 && <p role="status">찾는 학교가 없습니다.</p>}
        </div>
        <label htmlFor={ids.department}>학과</label>
        <select id={ids.department} value={department} disabled={!campus} onChange={(event) => setDepartment(event.target.value)}>
          <option value="">학과 선택</option>
          {departments.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <label htmlFor={ids.year}>학번 (입학연도)</label>
        <select id={ids.year} value={year} disabled={!campus} onChange={(event) => setYear(event.target.value)}>
          <option value="">입학연도 선택</option>
          {years.map((value) => <option key={value} value={value}>{value}년</option>)}
        </select>
        <button type="button" className="s-cta" disabled={!campus || !department || !year} onClick={confirm}>확인</button>
      </dialog>
    </>
  );
}
