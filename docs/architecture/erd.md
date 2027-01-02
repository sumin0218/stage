# ERD

[Aggregate와 비즈니스 규칙](../domain/aggregates.md)의 규칙을 PostgreSQL 테이블, 키, 제약조건으로 옮긴다. 테이블은 [컨텍스트](contexts.md#컨텍스트-목록)별로 나눠 적었다. 테이블마다 쓰는 컨텍스트는 그 데이터를 가진 컨텍스트 하나다. 용어는 [도메인 용어 사전](../domain/glossary.md)을 따르고, 결정 이유와 검토한 대안은 [ADR 0005](../adr/0005-data-model.md)에 있다. [Drizzle 스키마](#drizzle-스키마)는 이 문서를 그대로 옮긴다.

> **2027-01-02 아티스트 공개 동의와 인스타그램 아이디(R45, #85):** 마이그레이션 0023이 `artists.photo_public_consent`와 `bio_public_consent`를 사진·소개 공개 `profile_public_consent` 하나로 합치고, `instagram_handle`, `instagram_public_consent`와 CHECK `artists_instagram_handle_check`를 더했다(정할 것 12, 20). 있던 행은 두 동의가 모두 있을 때만 사진·소개 공개로 옮겼다. 하나만 동의한 사진이나 소개가 새로 공개되지 않게 하기 위해서다.

> **2027-01-02 계정 프로필과 휴대전화 인증(R51, R56, R64, R65, #155):** 마이그레이션 0022가 `accounts`에 `phone`, `birth_date`, `campus_id`, `department`, `admission_year`, `updated_at`을 더하고 `phone_verifications`를 만들었다. 기존 계정은 휴대전화 번호와 생년월일이 비어 보완 필요다([ADR 0018](../adr/0018-phone-verification.md)).

> **2027-01-02 학과 목록(R63, #155):** 마이그레이션 0021이 `departments`를 더하고 공공 데이터 시드(학과 13,640개, 캠퍼스 410개)를 넣었다. 기본 키는 (`campus_id`, `name`)이다. 계정의 학교 소속 열은 0022에서 더했다([ADR 0017](../adr/0017-department-list.md)).

> **2027-01-02 학교 목록(D56, R61, R62, #123):** 마이그레이션 0020이 `schools`, `campuses`, `school_email_domains`와 `clubs.campus_id`, `club_applications.campus_id`를 더하고 `club_applications_school_email_check`에서 `.ac.kr` 조건을 뺐다. 같은 마이그레이션에 공공 데이터 시드(학교 387개, 캠퍼스 422개, 메일 도메인 392개)가 들어 있다. 그 전의 동아리와 신청은 캠퍼스가 비어 있다.

> **2027-01-02 큐시트와 진행 기록 정리(#153):** 마이그레이션 0019가 큐시트, 무대, 출연, 진행 이력 테이블(`cue_sheets`, `segments`, `appearances`, `live_logs`)과 열거형 `segment_status`, `live_log_kind`, 진행 이력 보호 트리거 함수를 지웠다. 저장한 아티스트 역할은 계정에 연결된 그 동아리의 프로필을 라인업(`show_artists`)에 넣은 뒤 지웠고, 연결된 프로필이 없는 행은 그대로 지웠다. `show_role`은 `LEAD`, `STAFF`만 남았다. 공연 종료 명령으로 저장하던 `shows.status = 'ENDED'`는 `PUBLISHED`로 바꾸고, 종료 예정 시각보다 일찍 끝낸 공연은 `ended_at`을 종료 예정 시각으로 옮긴 뒤 `ended_at`과 그 CHECK를 지웠다. 배포한 DB가 없어 개발·테스트 데이터뿐이다.

> **2026-12-30 범위 변경([ADR 0010](../adr/0010-scope-without-live-progress.md)):** 큐시트와 무대 진행을 제품에서 뺐다. `shows.ends_at`은 #152에서 더했다(마이그레이션 0009). `show_artists`와 `artists.tagline`은 #154에서 더했다(마이그레이션 0011). 계정 프로필 열은 #155에서 더했다(마이그레이션 0022).

> **2027-01-02 공연 대표 사진(R60, #178):** 마이그레이션 0018이 `show_photos`와 UNIQUE `show_photos_show_id_position_key`, CHECK `show_photos_position_check`를 더했다. 8장 상한은 공연 행 잠금으로 지킨다.

> **2027-01-02 외부 아티스트 유형(R59, #180):** 마이그레이션 0017이 열거형 `guest_type`과 `artists.guest_type`, `artists.school_name`, CHECK `artists_guest_type_check`, `artists_school_name_check`를 더했다. 그 전에 계정 없이 있던 프로필(배포한 DB가 없어 개발·테스트 데이터뿐이다)은 학교 밖 `EXTERNAL`로 채웠다.

> **2027-01-02 공개 조건(R58, #167):** 마이그레이션 0016이 공개 조건 CHECK를 `shows_status_publish_requirements_check`로 바꿨다. 작성 중이 아닌 공연은 시작·종료 예정 시각, 공연장 이름, 공연 소개, 안내, 유의사항이 모두 있어야 한다. 바꾸기 전에 공개 조건을 채우지 않은 채 공개된 공연(배포한 DB가 없어 개발·테스트 데이터뿐이다)에 종료 예정 시각은 시작 두 시간 뒤, 글은 "공연 소개를 준비하고 있어요." 같은 안내 문구로 채웠다. 예매 준비(정원, 예매 오픈 시각)는 다른 테이블이라 CHECK에 넣지 않았다([ADR 0015](../adr/0015-publish-readiness-port.md)).

> **2027-01-01 동아리 장르(D34, #177):** 마이그레이션 0015가 열거형 `club_genre`와 `club_applications.genre`, `clubs.genre`를 더했다. 두 열은 NOT NULL이고, 그 전의 행(배포한 DB가 없어 개발·테스트 데이터뿐이다)은 `HIP_HOP`으로 채웠다. 공연은 장르를 저장하지 않는다(R57).

> **2026-12-31 시안 확정(D47, D48, D51):** 마이그레이션 0014(#188)가 입구 테이블 `gates`와 `check_ins.gate_id`, `manual_entries.gate_id`를 지웠다([ADR 0012](../adr/0012-check-in-without-gates.md)). `club_applications.official_link`는 홈페이지 주소 `homepage_url`과 인스타그램 주소 `instagram_url`로 나눴고, 승인하면 두 주소를 `clubs`에 옮긴다. 임원진의 스태프 역할은 행으로 저장하지 않는다([ADR 0013](../adr/0013-officers-are-staff.md)).

## 표기 규칙

| 대상 | 규칙 | 예 |
| --- | --- | --- |
| 테이블 | snake_case 복수형. 연결 테이블도 용어 사전의 이름을 쓴다 | `shows`, `check_ins`, `show_participants` |
| 열 | snake_case. Drizzle의 `casing: 'snake_case'` 설정으로 TypeScript 필드(camelCase)와 잇는다 | `poster_key` ↔ `posterKey` |
| 열거형 | 타입 이름은 snake_case 단수형, 값은 용어 사전의 UPPER_SNAKE_CASE | `ticket_status`의 `ISSUED` |
| 제약조건과 인덱스 | `{테이블}_{열}_{종류}`. 종류는 `pkey`, `key`(UNIQUE), `fkey`, `check`, `idx`다 | `tickets_qr_token_key` |
| 시각 | `timestamptz`. 이름은 `_at`으로 끝난다 | `starts_at` |

- 식별자는 UUID v7이다. PostgreSQL 17에는 UUID v7 함수가 없으므로 API가 Drizzle의 `$defaultFn`으로 만들어 넣는다. 연결 테이블과 공연마다 한 행인 테이블은 식별자를 따로 두지 않고 복합 기본 키를 쓴다.
- 유입 테이블만 UUID v4를 쓴다. UUID v7에는 만든 시각이 들어 있어, 같은 트랜잭션에서 발급한 티켓과 이어 볼 수 있기 때문이다(R37).
- QR 토큰, 초대 링크 토큰, 가입 링크 토큰은 식별자와 따로 만든다. 32바이트 보안 난수를 base64url로 쓴 43자다. QR 토큰과 초대 링크 토큰은 관객과 임원진에게 다시 보여 줘야 하므로 원문을 저장한다. 가입 링크 토큰은 켜져 있는 동안 누구나 부원이 될 수 있는 값이라 만들 때 한 번만 보여 주고 해시만 저장한다. 잃어버리면 새로 만든다. 인증 비밀값(인증 코드와 인증 토큰)도 해시만 저장한다. 이 값들은 모두 로그와 오류 응답에 넣지 않는다.
- 이메일은 소문자로 바꿔 저장하고 CHECK(`email = lower(email)`)로 확인한다. 대소문자만 바꾼 이메일로 계정을 하나 더 만들거나(R1) 티켓을 한 장 더 받는(R28) 일을 막는다.
- 규칙을 판단하는 시각(예매 오픈, 초대 링크와 인증의 만료)은 잠금을 얻은 뒤의 `statement_timestamp()`로 정한다. `now()`는 트랜잭션을 시작한 시각이라 잠금을 기다린 시간을 반영하지 못한다. `created_at` 같은 기록 시각의 기본값은 `now()`다.
- 시각은 UTC로 저장하고 화면에서 한국 시간으로 보여 준다.
- 공연 진행 상태는 저장하지 않는다. API가 응답할 때 `starts_at`, `ends_at`과 API 서버의 시각으로 계산한다(R49). 저장하지 않으므로 상태를 바꾸는 예약 작업도 없다.

## 테이블 목록

| 컨텍스트 | 테이블 | 용어 | Aggregate | 기본 키 |
| --- | --- | --- | --- | --- |
| 학교 | `schools` | 학교 | `School` | `id` |
| 학교 | `campuses` | 캠퍼스 | `School` | `id` |
| 학교 | `school_email_domains` | 학교 메일 도메인 | `School` | `school_id`, `domain` |
| 학교 | `departments` | 학과 | `School` | `campus_id`, `name` |
| 계정과 권한 | `accounts` | 계정 | `Account` | `id` |
| 계정과 권한 | `account_sessions` | 세션 | `AccountSession` | `id` |
| 계정과 권한 | `stage_admins` | STAGE 관리자 | `StageAdmin` | `account_id` |
| 계정과 권한 | `club_members` | 구성원 | `ClubMember` | `club_id`, `account_id` |
| 계정과 권한 | `club_join_links` | 가입 링크 | `ClubJoinLink` | `id` |
| 계정과 권한 | `show_participants` | 공연 참여자 | `ShowParticipant` | `show_id`, `account_id`, `role` |
| 계정과 권한 | `email_verifications` | 이메일 인증 | `EmailVerification` | `id` |
| 계정과 권한 | `phone_verifications` | 휴대전화 인증 | `PhoneVerification` | `id` |
| 동아리 | `club_applications` | 동아리 등록 신청 | `ClubApplication` | `id` |
| 동아리 | `clubs` | 동아리 | `Club` | `id` |
| 동아리 | `artists` | 아티스트 | `Artist` | `id` |
| 공연 | `shows` | 공연 | `Show` | `id` |
| 공연 | `show_artists` | 공연 아티스트 | `ShowArtist` | `show_id`, `artist_id` |
| 공연 | `show_photos` | 공연 대표 사진 | `ShowPhoto` | `id` |
| 예매·티켓 | `inventories` | 재고 루트 | `Inventory` | `show_id` |
| 예매·티켓 | `ticket_allocations` | 티켓 유형별 배정량(재고의 유형 행) | `Inventory` | `show_id`, `ticket_type` |
| 예매·티켓 | `invite_quotas` | 초대 한도 | `Inventory` | `show_id`, `artist_id` |
| 예매·티켓 | `invite_links` | 초대 링크 | `InviteLink` | `id` |
| 예매·티켓 | `tickets` | 티켓 | `Ticket` | `id` |
| 예매·티켓 | `idempotency_keys` | 요청 키 | 요청 키 | `show_id`, `key` |
| 예매·티켓 | `booking_referrals` | 예매 유입 | 예매 유입 | `id` |
| 검표 | `check_ins` | 입장 기록 | `CheckIn` | `ticket_id` |
| 검표 | `manual_entries` | 수동 입장 | `ManualEntry` | `id` |
| 알림 | `outbox_events` | 발송 대기 이벤트 | `OutboxEvent` | `id` |
| 통계 | `visit_referrals` | 방문 유입 | 방문 유입 | `id` |

아래 그림에는 컨텍스트마다 그 테이블의 열을 모두 적었다. 다른 컨텍스트의 테이블은 외래 키가 가리키는 열만 적었다.

## 학교, 계정과 권한, 동아리

~~~mermaid
erDiagram
  schools ||--|{ campuses : "캠퍼스"
  schools ||--o{ school_email_domains : "메일 도메인"
  campuses |o--o{ school_email_domains : "좁힌 캠퍼스"
  campuses ||--o{ departments : "학과"
  campuses |o--o{ accounts : "학교 소속"
  departments |o--o{ accounts : "학과"
  campuses |o--o{ clubs : "학교 연결"
  campuses |o--o{ club_applications : "고른 캠퍼스"
  accounts ||--o{ account_sessions : "로그인"
  accounts ||--o| stage_admins : "STAGE 관리자"
  accounts ||--o{ club_applications : "신청한다"
  accounts ||--o{ club_applications : "결정한다"
  club_applications |o--o| clubs : "승인으로 만든 동아리"
  club_applications |o--o{ club_applications : "다시 신청"
  accounts ||--o{ club_members : "속한다"
  clubs ||--o{ club_members : "구성원"
  clubs ||--o{ club_join_links : "가입 링크"
  club_members ||--o{ show_participants : "공연 역할"
  shows ||--o{ show_participants : "참여자"
  clubs ||--o{ artists : "소속"
  club_members |o--o| artists : "계정 연결"
  clubs ||--o{ shows : "연다"

  accounts {
    uuid id PK
    text email UK "소문자"
    text name "본명"
    text photo_key "S3 객체 키"
    text phone UK "인증한 번호, 숫자만"
    date birth_date "본인만"
    uuid campus_id FK "학교 소속 캠퍼스"
    text department FK "그 캠퍼스의 학과"
    smallint admission_year "학번(입학연도)"
    text password_hash "argon2id"
    timestamptz created_at
    timestamptz updated_at
  }
  stage_admins {
    uuid account_id PK, FK
    timestamptz granted_at
  }
  schools {
    uuid id PK
    text name UK "학교 이름"
    timestamptz created_at
    timestamptz updated_at
  }
  campuses {
    uuid id PK
    uuid school_id FK
    text name "캠퍼스 이름, 없으면 하나뿐인 캠퍼스"
    text region "시·도"
    timestamptz created_at
    timestamptz updated_at
  }
  school_email_domains {
    uuid school_id PK, FK
    text domain PK "소문자, @ 뒤"
    uuid campus_id FK "좁힌 캠퍼스"
    timestamptz created_at
  }
  departments {
    uuid campus_id PK, FK
    text name PK "학과 이름, 캠퍼스 안에서 하나"
    timestamptz created_at
    timestamptz updated_at
  }
  club_applications {
    uuid id PK
    uuid account_id FK "신청자"
    text slug "주소"
    text name
    club_genre genre "동아리 장르"
    text description
    uuid campus_id FK "고른 캠퍼스, 0020 전 신청은 없다"
    text school_name "신청할 때의 캠퍼스 이름, 0020 전은 적은 학교 이름"
    text school_email "소문자, 고른 캠퍼스의 도메인"
    text homepage_url "홈페이지 주소, 0014 전 신청은 빌 수 있다"
    text instagram_url "인스타그램 주소, 0014 전 신청은 빌 수 있다"
    text president_post_link "회장 소개 게시물"
    text note "신청 메모"
    uuid previous_application_id FK "이전 신청, 같은 계정"
    club_application_status status
    text reject_reason
    uuid decided_by_account_id FK "결정한 STAGE 관리자"
    timestamptz decided_at
    uuid club_id FK, UK "승인으로 만든 동아리"
    timestamptz created_at
  }
  account_sessions {
    uuid id PK
    uuid account_id FK
    text token_hash UK "세션 토큰의 SHA-256"
    timestamptz created_at "로그인한 시각"
    timestamptz last_used_at
    timestamptz expires_at "로그인한 뒤 30일"
  }
  email_verifications {
    uuid id PK
    verification_purpose purpose
    text email "소문자"
    text secret_hash "인증 코드나 인증 토큰의 해시"
    integer attempt_count
    timestamptz expires_at
    timestamptz verified_at "성공한 시각"
    timestamptz created_at
  }
  phone_verifications {
    uuid id PK
    text email "요청한 계정이나 가입의 이메일, 소문자"
    text phone "숫자만"
    text secret_hash "인증 코드나 인증 토큰의 해시"
    integer attempt_count
    timestamptz expires_at
    timestamptz verified_at "성공한 시각"
    timestamptz created_at
  }
  clubs {
    uuid id PK
    text slug UK "주소"
    text name
    club_genre genre "승인한 신청에서, 바꾸지 않는다"
    uuid campus_id FK "학교 연결, 0020 전 동아리는 STAGE 관리자가 잇는다"
    text description
    text homepage_url "승인한 신청에서"
    text instagram_url "승인한 신청에서"
    timestamptz created_at
    timestamptz updated_at
  }
  club_members {
    uuid club_id PK, FK
    uuid account_id PK, FK
    club_role role
    timestamptz created_at
  }
  club_join_links {
    uuid id PK
    uuid club_id FK
    text token_hash UK "가입 링크 토큰의 SHA-256"
    uuid created_by_account_id FK
    timestamptz created_at
    timestamptz disabled_at "끈 시각"
  }
  show_participants {
    uuid show_id PK, FK
    uuid account_id PK, FK
    show_role role PK
    uuid club_id FK "공연을 연 동아리"
    timestamptz created_at
  }
  artists {
    uuid id PK
    uuid club_id FK
    uuid account_id FK "연결한 부원 계정"
    guest_type guest_type "외부 아티스트 유형"
    text school_name "다른 대학의 학교 이름"
    text slug "동아리 안에서 UNIQUE"
    text name
    text tagline "한 줄 소개"
    text photo_key "S3 객체 키"
    text bio "소개"
    boolean profile_public_consent "사진·소개 공개"
    text instagram_handle "인스타그램 아이디"
    boolean instagram_public_consent "인스타그램 공개"
    timestamptz created_at
    timestamptz updated_at
  }
  shows {
    uuid id PK
    uuid club_id FK
  }
~~~

| 테이블 | 제약조건 | 규칙 |
| --- | --- | --- |
| `schools` | UNIQUE `schools_name_key`(`name`), CHECK `schools_name_check`(앞뒤 공백 없이 1–60자) | R62 |
| `campuses` | UNIQUE `campuses_school_id_name_key`(`school_id`, `name`) NULLS NOT DISTINCT, UNIQUE `campuses_id_school_id_key`(`id`, `school_id`), CHECK `campuses_name_check`(앞뒤 공백 없이 1–40자) | R62 |
| `school_email_domains` | 기본 키(`school_id`, `domain`), 외래 키 (`campus_id`, `school_id`) → `campuses`(`id`, `school_id`), CHECK `school_email_domains_domain_check`(소문자 라벨을 점으로 이은 도메인) | R61, R62 |
| `departments` | 기본 키 `departments_pkey`(`campus_id`, `name`), 외래 키 `departments_campus_id_fkey`, CHECK `departments_name_check`(앞뒤 공백 없이 1–60자) | R63 |
| `accounts` | UNIQUE(`email`), CHECK(`email = lower(email)`) | R1 |
| `accounts` | CHECK(본명 1–50자) | — |
| `accounts` | UNIQUE `accounts_phone_key`(`phone`), CHECK `accounts_phone_check`(`^01[016789][0-9]{7,8}$`) | R56, R64 |
| `accounts` | 외래 키 `accounts_campus_id_fkey`, 외래 키 `accounts_department_fkey` (`campus_id`, `department`) → `departments`(`campus_id`, `name`) ON UPDATE CASCADE, CHECK `accounts_affiliation_check`(셋 다 있거나 셋 다 없다), CHECK `accounts_admission_year_check`(1900–2999) | R51, R63 |
| `account_sessions` | UNIQUE(`token_hash`), CHECK(`expires_at > created_at`) | — |
| `stage_admins` | 기본 키(`account_id`) | — |
| `club_applications` | 부분 UNIQUE(`account_id`) WHERE `status = 'PENDING'` | R42 |
| `club_applications` | 부분 UNIQUE(`slug`) WHERE `status = 'PENDING'`, CHECK(주소 형식) | R43 |
| `club_applications` | CHECK(상태와 결정 열), CHECK(반려이면 이유가 있다), UNIQUE(`club_id`) | R44 |
| `club_applications` | CHECK(`school_email = lower(school_email) AND school_email LIKE '%_@%_.%_'`), CHECK(`homepage_url LIKE 'https://%'`), CHECK(`instagram_url LIKE 'https://%'`), CHECK(`president_post_link LIKE 'https://%'`) | — |
| `club_applications` | UNIQUE(`id`, `account_id`), 외래 키 (`previous_application_id`, `account_id`) → `club_applications`(`id`, `account_id`) | R54 |
| `email_verifications` | CHECK(`attempt_count >= 0`), CHECK(`email = lower(email)`) | R5 |
| `phone_verifications` | CHECK `phone_verifications_attempt_count_check`, `phone_verifications_email_check`(소문자), `phone_verifications_phone_check`(번호 형식) | R56, R65 |
| `clubs` | UNIQUE(`slug`), CHECK(주소 형식) | R6 |
| `clubs` | CHECK(`homepage_url LIKE 'https://%'`), CHECK(`instagram_url LIKE 'https://%'`) | — |
| `club_members` | 기본 키(`club_id`, `account_id`). `show_participants`와 `artists`의 외래 키가 가리킨다 | R4, R41 |
| `club_members` | 부분 UNIQUE(`club_id`) WHERE `role = 'PRESIDENT'` | R2 |
| `club_join_links` | UNIQUE(`token_hash`), 부분 UNIQUE(`club_id`) WHERE `disabled_at IS NULL` | R40 |
| `show_participants` | 외래 키 (`club_id`, `account_id`) → `club_members`, (`show_id`, `club_id`) → `shows`(`id`, `club_id`) | R4 |
| `show_participants` | 부분 UNIQUE(`show_id`) WHERE `role = 'LEAD'` | R3 |
| `artists` | UNIQUE(`club_id`, `slug`), CHECK(주소 형식) | R6 |
| `artists` | UNIQUE `artists_id_club_id_key`(`id`, `club_id`). `show_artists`의 복합 외래 키가 가리킨다 | R50 |
| `artists` | 외래 키 (`club_id`, `account_id`) → `club_members` ON DELETE SET NULL (`account_id`), UNIQUE(`club_id`, `account_id`) | R41 |
| `artists` | CHECK `artists_guest_type_check`(`account_id`가 있으면 `guest_type`과 `school_name`이 없다), CHECK `artists_school_name_check`(`guest_type`이 `OTHER_SCHOOL`일 때만 `school_name`이 있다) | R59 |
| `artists` | CHECK `artists_instagram_handle_check`(`instagram_handle`은 영문 소문자, 숫자, 마침표, 밑줄로 1–30자) | — |

- 주소는 `^[a-z0-9]+(-[a-z0-9]+)*$` 형식에 60자 이하다. 소문자만 받으므로 대소문자만 다른 주소가 생기지 않는다. 동아리, 아티스트, 공연이 같은 형식을 쓴다.
- 대표와 공연 대표가 한 명 이상인지는 제약조건으로 나타낼 수 없다. 신청 승인과 공연 만들기가 대표 행과 공연 대표 행을 함께 넣고, 넘기기와 바꾸기가 한 트랜잭션에서 행을 옮긴다. 한 명을 넘지 않는 것은 부분 UNIQUE가 막는다(R2, R3). 둘 다 [정합성 점검 쿼리](#정합성-점검-쿼리)로 본다.
- 공연 참여자 한 행은 역할 하나다. 한 계정이 한 공연에서 스태프와 아티스트를 함께 맡으면 행이 둘이다(UC-05, D10). 임원진의 스태프 역할은 행이 없어도 계산되므로 스태프 행은 부원에게만 새로 만든다(D48, R55).
- `show_participants.club_id`는 공연을 연 동아리다. (`show_id`, `club_id`) 외래 키가 이 값을 공연과 맞추고, (`club_id`, `account_id`) 외래 키가 그 동아리 구성원만 받는다. 공연 역할을 남긴 채 방출하면 이 외래 키가 막는다(R4).
- `artists.account_id`는 그 프로필에 연결한 부원의 계정이다. 외부 아티스트의 프로필은 비워 둔다. (`club_id`, `account_id`) 외래 키가 그 동아리 구성원만 받고, 방출로 구성원 행이 지워지면 `account_id`만 비운다. UNIQUE(`club_id`, `account_id`)는 비운 값끼리 겹쳐도 통과하므로 연결한 계정만 한 프로필에 묶는다(R41).
- `artists.profile_public_consent`는 사진과 소개를, `instagram_public_consent`는 인스타그램 아이디를 관객에게 보여도 된다는 동의다(정할 것 12). 둘 다 기본값은 거짓이다. 인스타그램 아이디는 `@` 없이 소문자로 저장하고, API가 앞의 `@`와 공백을 지운 뒤 형식 CHECK가 한 번 더 막는다(정할 것 20). 계정에 연결한 프로필의 세 열과 소개는 연결된 계정만 바꾼다(R45).
- `artists.guest_type`은 외부 아티스트 유형이고 `school_name`은 다른 대학의 학교 이름이다(R59). 연결한 프로필은 둘 다 비운다. 방출로 `account_id`가 비면 유형도 빈 채로 남는다. 외래 키의 SET NULL은 다른 열을 채울 수 없고, 그 사람이 다른 대학 소속인지 학교 밖인지도 알 수 없기 때문이다. 그래서 CHECK는 연결이 없는 프로필에 유형을 강제하지 않고, 새 외부 아티스트의 유형은 API가 채운다.
- 가입 링크는 끄면 `disabled_at`을 적고 지우지 않는다. 새로 만들 때는 같은 트랜잭션에서 켜진 링크를 먼저 끈다(R40).
- 휴대전화 인증은 이메일 인증과 같은 조건부 UPDATE를 쓴다. 코드는 3분, 인증 토큰은 30분이다(R56). `email`은 인증을 요청한 계정의 이메일이나 가입 중인 이메일이고, 토큰은 그 이메일의 계정에만 쓴다. 보내기 제한은 번호와 이메일마다 지난 하루의 행을 센다(R65).
- 이메일 인증은 코드를 비교하기 전에 조건부 UPDATE로 `attempt_count`를 하나 올린다. `verified_at IS NULL`이고 만료 전이며 `attempt_count`가 정한 횟수보다 작을 때만 올라가고, 행 잠금이 동시에 보낸 확인 요청을 한 번에 하나씩 세므로 시도는 다섯 번을 넘지 않는다(R5). 코드가 맞으면 `verified_at IS NULL`이고 만료 전일 때만 `secret_hash`를 인증 토큰의 해시로 바꾸고 `expires_at`을 30분 뒤로 옮긴다. 그래서 같은 코드도 한 번만 성공한다. 그 뒤로는 `verified_at`이 있고 만료 전인 행만 인증 토큰으로 받는다([API 설계](api.md#이메일-인증)).
- 로그인은 이메일과 비밀번호로 한다. 비밀번호는 argon2id 해시만 저장한다. 공연 당일 메일이 늦어도 스태프가 로그인할 수 있어야 하기 때문이다. 로그인 상태는 해시만 저장하는 세션 토큰으로 유지한다([API 설계](api.md#운영진-로그인)).
- 세션 한 행은 로그인 한 번이다. 세션 토큰의 SHA-256만 저장하므로 테이블이 새어도 토큰을 쓸 수 없다. 세션은 `last_used_at`에서 7일 뒤와 `expires_at`(로그인한 뒤 30일) 가운데 이른 때 끝난다. `last_used_at`은 한 시간에 한 번까지만 고친다. 로그아웃하면 그 행을 지우고, 같은 계정이 다시 로그인하면 끝난 세션을 지운다.
- 계정은 이메일 인증에 성공한 뒤 만든다(UC-01). 그래서 계정에는 인증 여부를 나타내는 열이 없다.
- `accounts.name`은 본명이다. 사진은 비워 둘 수 있고 계정 주인만 고친다(UC-31). 앞뒤 공백은 저장하기 전에 지운다.
- 계정 프로필(#155, D26, D49): 문자로 인증한 휴대전화 번호, 생년월일, 학교 소속(`campus_id`, `department`, `admission_year`)이다. `campus_id`는 STAGE 관리자가 관리하는 학교 목록(#123)의 캠퍼스를, (`campus_id`, `department`)는 그 캠퍼스의 학과를 가리킨다. 학과 이름을 고치면 계정의 학과도 함께 바뀌고(ON UPDATE CASCADE), 계정이 고른 학과는 지우지 못한다(R63). 학번은 입학연도이고 학교가 주는 개인 학번은 받지 않는다. 휴대전화 번호는 숫자만 저장하고 한 계정만 가진다(R64). 번호와 생년월일은 NOT NULL이 아니다. 문자를 보내지 못해 번호 없이 가입한 계정과 #155 전의 계정이 있기 때문이다. 둘 중 하나라도 없으면 보완 필요다([ADR 0018](../adr/0018-phone-verification.md)). 보관 기간은 [개인정보 항목](../planning/README.md#개인정보-항목)을 따른다. 표시 이름, 한 줄 소개, 인스타그램 아이디 열은 두지 않는다(D15의 표시 이름을 D26이 없앴다).
- STAGE 관리자는 `stage_admins`에 행이 있는 계정이다. 서버에서 실행하는 명령(`admin:grant`, `admin:revoke`)이 행을 넣고 지운다. API에는 이 테이블을 바꾸는 경로가 없다(D14).
- 동아리 등록 신청의 상태와 결정 열은 CHECK로 맞춘다. `PENDING`이면 `decided_by_account_id`, `decided_at`, `club_id`, `reject_reason`이 모두 비어 있다. `APPROVED`이면 `decided_by_account_id`, `decided_at`, `club_id`가 있고 `reject_reason`이 없다. `REJECTED`이면 `decided_by_account_id`, `decided_at`, `reject_reason`이 있고 `club_id`가 없다(R44).
- 결정은 신청 행을 `FOR NO KEY UPDATE`로 잠근 뒤 `status = 'PENDING'`인지 보고, 조건부 UPDATE(`WHERE id = $1 AND status = 'PENDING'`)로 적는다. 승인은 같은 트랜잭션에서 `clubs`와 대표 `club_members` 행을 먼저 넣은 뒤 신청 행에 `club_id`를 적는다. 외래 키가 바로 검사되기 때문이다.
- 신청은 행을 넣은 뒤 같은 `slug`의 `clubs` 행이 있는지 읽는다. 넣을 때 부분 UNIQUE 검사가 진행 중인 승인을 기다리므로, 그 뒤의 읽기는 승인으로 생긴 동아리를 본다(R43). 대기 중이 아닌 신청끼리는 주소가 겹쳐도 된다. 반려된 신청의 주소로 다시 신청할 수 있기 때문이다.
- 이미 있는 동아리에는 신청 행이 없다. 이 동아리들은 승인된 것으로 본다(D13).
- 학교 메일은 신청을 넣을 때 목적 `SCHOOL`의 인증 토큰으로 확인한 주소다. 학교 메일과 신청 메모는 신청자 본인과 STAGE 관리자에게만 보인다.
- 학교 메일이 어느 학교의 것인지는 메일 도메인과 그 위 도메인들(`mail.hongik.ac.kr`이면 `mail.hongik.ac.kr`, `hongik.ac.kr`, `ac.kr`)을 `school_email_domains.domain`에서 찾는다. 도메인 하나를 여러 학교가 쓸 수 있어(한국폴리텍 대학들의 `kopo.ac.kr`) 기본 키는 (학교, 도메인)이다(R61).
- 학과는 캠퍼스마다 따로 있고 (캠퍼스, 이름)이 기본 키다(R63). 따로 된 식별자를 두지 않아 계정은 학과 이름을 그대로 저장한다. 목록은 마이그레이션 0021의 시드에서 시작하고 STAGE 관리자가 더하고 고치고 뺀다([ADR 0017](../adr/0017-department-list.md)).
- 인덱스: `school_email_domains(domain)`, `clubs(campus_id)`, `club_applications(campus_id)`, `club_applications(status, created_at)`, `club_applications(account_id)`, `account_sessions(account_id)`, `club_members(account_id)`, `show_participants(account_id)`, `show_participants(club_id, account_id)`, `email_verifications(email)`, `phone_verifications(phone)`, `phone_verifications(email)`, `phone_verifications(created_at)`, `accounts(campus_id, department)`. `artists(club_id, account_id)`는 UNIQUE가 인덱스를 만든다.

## 공연

~~~mermaid
erDiagram
  clubs ||--o{ shows : "연다"
  shows ||--o{ show_artists : "공연 아티스트"
  artists ||--o{ show_artists : "배정"
  shows ||--o{ show_photos : "공연 대표 사진(8장까지)"

  shows {
    uuid id PK
    uuid club_id FK
    text slug "동아리 안에서 UNIQUE"
    text name
    show_status status
    ticketing_mode ticketing_mode
    timestamptz starts_at "공개할 때 필요"
    timestamptz ends_at "starts_at보다 늦다, 공개할 때 필요"
    text venue_name "공개할 때 필요"
    text venue_location "주소나 건물·층 안내, 공개 조건 아님"
    text venue_guide "장소와 교통편 안내, 공개할 때 필요"
    text poster_key "S3 객체 키"
    text poster_color "포스터 색"
    show_theme theme
    text accent_color "포인트 컬러"
    text description "공연 소개, 공개할 때 필요"
    text notice "유의사항, 공개할 때 필요"
    timestamptz published_at
    timestamptz created_at
    timestamptz updated_at
  }
  show_artists {
    uuid show_id PK, FK
    uuid club_id FK "공연을 연 동아리"
    uuid artist_id PK, FK
    timestamptz created_at
  }
  show_photos {
    uuid id PK "사진 ID"
    uuid show_id FK
    text object_key "S3 객체 키"
    integer position "올린 순서, 공연 안에서 UNIQUE"
    timestamptz created_at
  }
  clubs {
    uuid id PK
  }
  artists {
    uuid id PK
  }
~~~

| 테이블 | 제약조건 | 규칙 |
| --- | --- | --- |
| `shows` | UNIQUE(`club_id`, `slug`), CHECK(주소 형식) | R8 |
| `shows` | UNIQUE(`id`, `club_id`). `show_participants`의 복합 외래 키가 가리킨다 | R4 |
| `shows` | CHECK `shows_status_publish_requirements_check`(`status = 'DRAFT'` 이거나 `starts_at`, `ends_at`, `venue_name`, `description`, `venue_guide`, `notice`가 모두 있다) | R58 |
| `shows` | CHECK((`status = 'DRAFT'`) = (`published_at IS NULL`)) | R9 |
| `shows` | CHECK `shows_ends_at_check`(`ends_at IS NULL OR ends_at > starts_at`). 같은 시각은 거부한다 | R48 |
| `shows` | CHECK(`accent_color ~ '^#[0-9A-F]{6}$'`) | — |
| `shows` | CHECK(`poster_color ~ '^#[0-9A-F]{6}$'`) | R47 |
| `show_artists` | 기본 키(`show_id`, `artist_id`). 외래 키 (`show_id`, `club_id`) → `shows`(`id`, `club_id`)와 (`artist_id`, `club_id`) → `artists`(`id`, `club_id`)(삭제 제한). 두 외래 키가 같은 `club_id`를 써서 그 공연을 연 동아리의 아티스트만 받는다 | R7, R50 |
| `show_photos` | UNIQUE `show_photos_show_id_position_key`(`show_id`, `position`), CHECK `show_photos_position_check`(`position > 0`). 외래 키 `show_id` → `shows`. 8장 상한은 공연 행 잠금으로 지킨다 | R60 |

- `ends_at`은 공연 종료 예정 시각이다(#152). 시작 예정 시각과 같거나 이르면 API가 400 `VALIDATION_FAILED`로 거부하고 CHECK가 한 번 더 막는다. 공연 진행 상태는 저장하지 않는다. 공개할 때 `ends_at`도 필요하다(정할 것 15, R58, [유스케이스 UC-40](../domain/use-cases.md#uc-40-공연-일정과-공연-진행-상태)).
- 공개 조건(R58)의 공연 값은 CHECK가 막고, 예매 준비(`inventories.capacity` 1 이상, `booking_opens_at`)는 공개와 티켓 배정 저장이 같은 `shows` 행을 잠가 지킨다. 공개는 `FOR NO KEY UPDATE`, 티켓 배정 저장은 `FOR SHARE`로 잠근 뒤 재고 루트를 잠근다([ADR 0015](../adr/0015-publish-readiness-port.md)).
- `venue_location`은 공연 위치다(#163). 공연장 이름(`venue_name`), 오시는 길(`venue_guide`)과 따로 두고 공연 팸플릿의 "위치"에 보인다(D29). 공개 조건이 아니며 100자 제한은 API가 검사한다. 공용 공연장(#118)을 고른 공연에서 등록된 주소와 어떻게 합칠지는 #118에서 정한다.
- `show_artists`는 공연과 아티스트 프로필을 직접 잇는다(#154). 외부 아티스트도 그 동아리의 아티스트 프로필이므로 같은 테이블에 넣는다. 마이그레이션 0011이 그때의 출연(큐시트의 무대별 아티스트)에서 공연·아티스트 조합을 하나씩 옮겼다.
- 라인업은 순서를 저장하지 않는다. 응답이 아티스트 이름 가나다 순으로 보인다(정할 것 28, R52). 마이그레이션 0013이 라인업 순서 `position`과 그 CHECK를 지웠다. 배정과 빼기는 공연 종료 판단(정할 것 16)을 위해 공연 행을 `FOR NO KEY UPDATE`로 잠근 뒤 쓴다.
- 라인업과 출연자 페이지의 역할 표시(예: "보컬")는 `artists.tagline`이다(정할 것 19). 30자 제한은 API가 검사한다.
- 아티스트 역할은 저장하지 않는다. 계정에 연결된 프로필(`artists.account_id`)이 `show_artists`에 있으면 그 계정이 가진다(R53, [ADR 0011](../adr/0011-artist-role-from-lineup.md)). 전에 저장한 `show_participants`의 `ARTIST` 행은 마이그레이션 0019가 라인업으로 옮기고 지웠다.
- 인덱스: `show_artists(artist_id)`. 계정에 연결된 프로필의 공연 목록(`GET /studio/me`)과 R7의 외래 키 검사가 쓴다.
- `show_photos`는 공연 대표 사진이다(#178, D35). 팸플릿의 공연 소개 아래에 `position` 순으로 보이고, 포스터 자리에는 쓰지 않는다. 더하고 지울 때는 공연 행을 `FOR NO KEY UPDATE`로 잠근 뒤 장수를 세고(8장까지), 지금 가장 큰 `position` 다음 값으로 넣는다. 지워도 남은 사진의 `position`은 바꾸지 않는다(R60). 공연별 조회는 UNIQUE(`show_id`, `position`)의 인덱스를 쓴다.
- `poster_key`, `show_photos.object_key`, `artists.photo_key`, `accounts.photo_key`는 이미지 저장소의 객체 키다. 이미지를 바꿀 때마다 새 키를 쓰고, 이전 객체는 커밋한 뒤 지운다. 이미지 주소는 응답을 만들 때 서명한다(R46, [ADR 0009](../adr/0009-image-upload.md)).
- `poster_color`는 포스터를 올릴 때 서버가 고른 색이다. 포스터를 지우면 함께 비우고, 자동이던 `accent_color`도 비운다. `accent_color`가 비었거나 이 값과 같으면 포인트 컬러를 자동으로 둔 것으로 보고, 새 포스터를 올릴 때 새 포스터 색으로 바꾼다(R47).

## 예매·티켓

> **2026-12-29 변경 예정(D16, D17):** 관객은 LIVE와 STUDIO가 함께 쓰는 STAGE 계정으로 로그인해 예매하고, 유효 티켓은 공연마다 계정당 한 장이다. 아래의 인증 이메일 기준 설명은 #33(LIVE 회원 가입과 로그인)과 #35(회원 일반 예매)에서 계약, 스키마, 코드와 함께 계정 기준으로 바꾼다. 결정은 [유스케이스](../domain/use-cases.md#정한-운영-방식), 바뀌는 범위는 [시안 정합화](../planning/design-alignment.md#9-api와-데이터-변경)에 있다.

~~~mermaid
erDiagram
  shows ||--o| inventories : "재고 루트"
  inventories ||--|{ ticket_allocations : "유형 행"
  inventories ||--o{ invite_quotas : "초대 한도"
  artists ||--o{ invite_quotas : "출연자"
  ticket_allocations ||--o{ invite_links : "확보"
  invite_quotas |o--o{ invite_links : "출연자 초대"
  ticket_allocations ||--o{ tickets : "발급"
  invite_links |o--o| tickets : "사용"
  inventories ||--o{ idempotency_keys : "요청 키"
  tickets |o--o{ idempotency_keys : "처음 돌려준 티켓"
  inventories ||--o{ booking_referrals : "예매 유입"
  artists ||--o{ booking_referrals : "출연자"

  inventories {
    uuid show_id PK, FK
    integer capacity "정원"
    timestamptz booking_opens_at "예매 오픈"
    timestamptz created_at
    timestamptz updated_at
  }
  ticket_allocations {
    uuid show_id PK, FK
    ticket_type ticket_type PK
    integer allocation "배정량"
    integer valid_count "유효 티켓 수"
  }
  invite_quotas {
    uuid show_id PK, FK
    uuid artist_id PK, FK
    integer quota "초대 한도"
  }
  invite_links {
    uuid id PK
    uuid show_id FK
    ticket_type ticket_type FK "초대 유형만"
    uuid artist_id FK "출연자 초대만"
    text token UK "링크 주소의 비밀값"
    invite_link_status status
    timestamptz expires_at
    timestamptz used_at
    timestamptz revoked_at
    uuid created_by_account_id FK
    timestamptz created_at
  }
  tickets {
    uuid id PK
    uuid show_id FK
    ticket_type ticket_type FK
    ticket_status status
    text verified_email "인증 이메일, 현장 발급은 없음"
    text qr_token UK "현장 발급은 없음"
    uuid invite_link_id FK, UK
    timestamptz issued_at
    timestamptz canceled_at
  }
  idempotency_keys {
    uuid show_id PK, FK
    text key PK
    uuid ticket_id FK
    timestamptz created_at
  }
  booking_referrals {
    uuid id PK "UUID v4"
    uuid show_id FK
    uuid artist_id FK
  }
  shows {
    uuid id PK
  }
  artists {
    uuid id PK
  }
~~~

| 테이블 | 제약조건 | 규칙 |
| --- | --- | --- |
| `inventories` | CHECK(`capacity >= 0`) | R22 |
| `ticket_allocations` | CHECK(`allocation >= 0`), CHECK(`valid_count >= 0`), CHECK(`valid_count <= allocation`) | R23 |
| `invite_quotas` | CHECK(`quota >= 0`) | R24 |
| `invite_links` | UNIQUE(`token`), UNIQUE(`id`, `show_id`, `ticket_type`) | R27, R30 |
| `invite_links` | 외래 키 (`show_id`, `ticket_type`) → `ticket_allocations`, (`show_id`, `artist_id`) → `invite_quotas` | R23, R24 |
| `invite_links` | CHECK(`ticket_type IN ('PERFORMER_INVITE', 'GUEST_INVITE')`), CHECK((`ticket_type = 'PERFORMER_INVITE'`) = (`artist_id IS NOT NULL`)) | R24 |
| `invite_links` | CHECK((`status = 'USED'`) = (`used_at IS NOT NULL`)), CHECK((`status = 'REVOKED'`) = (`revoked_at IS NOT NULL`)), CHECK(`expires_at > created_at`) | R27 |
| `tickets` | 부분 UNIQUE(`show_id`, `verified_email`) WHERE `status <> 'CANCELED'`, CHECK(`verified_email = lower(verified_email)`) | R28 |
| `tickets` | UNIQUE(`qr_token`) | R30 |
| `tickets` | UNIQUE(`invite_link_id`), 외래 키 (`invite_link_id`, `show_id`, `ticket_type`) → `invite_links`(`id`, `show_id`, `ticket_type`) | R27 |
| `tickets` | 외래 키 (`show_id`, `ticket_type`) → `ticket_allocations`, UNIQUE(`id`, `show_id`) | R25 |
| `tickets` | CHECK((`ticket_type = 'WALK_IN'`) = (`verified_email IS NULL`)), CHECK((`ticket_type = 'WALK_IN'`) = (`qr_token IS NULL`)), CHECK(`ticket_type <> 'WALK_IN' OR status = 'CHECKED_IN'`) | R28, R29 |
| `tickets` | CHECK((`ticket_type IN ('PERFORMER_INVITE', 'GUEST_INVITE')`) = (`invite_link_id IS NOT NULL`)), CHECK((`status = 'CANCELED'`) = (`canceled_at IS NOT NULL`)) | R27, R29 |
| `idempotency_keys` | 기본 키(`show_id`, `key`), 외래 키 (`ticket_id`, `show_id`) → `tickets`(`id`, `show_id`) | R31 |

- 재고 루트와 네 유형 행은 무료 티켓 공연의 첫 티켓 배정 설정(UC-08)에서 함께 만든다. 티켓 없는 공연에는 재고가 없다.
- 배정량 합이 정원을 넘지 않는지(R22)는 재고 루트를, 초대 한도 합이 출연자 초대 배정량을 넘지 않는지(R24)는 유형 행을 잠근 뒤 코드가 확인한다. 여러 행에 걸친 합이라 CHECK로 쓸 수 없다.
- 티켓은 자기 유형 행을 외래 키로 가리킨다. 유형 행이 없는 공연이나 유형으로는 발급할 수 없다.
- 잔량과 확보분은 저장하지 않는다. 확보분은 `status = 'ACTIVE' AND expires_at > statement_timestamp()`인 초대 링크 수이고, 잔량은 `allocation - valid_count - 확보분`이다.
- 관객 주소와 QR에는 초대 링크의 `token`과 티켓의 `qr_token`만 쓴다. 티켓 ID는 본인 티켓 응답에만 넣는다.
- 요청 키의 `ticket_id`는 키를 넣은 트랜잭션 안에서만 비어 있다. 커밋하기 전에 처음 돌려준 티켓을 적는다(R31). 같은 키에 다른 인증 이메일을 담은 요청은 `ticket_id`가 가리키는 티켓의 인증 이메일과 비교해 거부한다. 그래서 요청 키에는 이메일을 두지 않는다.
- 예매 유입에는 공연과 출연자만 있다. 티켓, 이메일, 시각이 없어 어느 예매에서 온 행인지 알 수 없다(R37). 출연자별 예매 유입은 행 수로 센다.
- 인덱스: `invite_links(show_id, ticket_type, status)`, `invite_links(show_id, artist_id)`, `tickets(show_id, ticket_type, status)`, `booking_referrals(show_id, artist_id)`. 티켓 다시 열기는 R28의 부분 UNIQUE 인덱스를 쓴다.

## 검표, 알림, 통계

~~~mermaid
erDiagram
  tickets ||--o| check_ins : "입장 기록"
  tickets ||--o{ manual_entries : "수동 입장"
  accounts ||--o{ check_ins : "검표한 계정"
  accounts ||--o{ manual_entries : "기록한 스태프"
  shows ||--o{ visit_referrals : "방문 유입"
  artists ||--o{ visit_referrals : "출연자"

  check_ins {
    uuid ticket_id PK, FK
    uuid show_id FK
    check_in_method method
    timestamptz checked_in_at "첫 입장 시각"
    uuid checked_in_by_account_id FK
  }
  manual_entries {
    uuid id PK
    uuid show_id FK
    uuid ticket_id FK
    timestamptz entered_at "들여보낸 시각"
    manual_entry_result result
    uuid recorded_by_account_id FK "기록한 스태프"
    timestamptz recorded_at
  }
  outbox_events {
    uuid id PK "메일 중복 방지 키"
    outbox_event_kind kind
    jsonb payload "메일에 쓸 값, 처리 뒤 비운다"
    outbox_status status
    integer attempt_count
    timestamptz next_attempt_at
    text last_error_code
    timestamptz created_at
    timestamptz processed_at
  }
  visit_referrals {
    uuid id PK "UUID v4"
    uuid show_id FK
    uuid artist_id FK
  }
  tickets {
    uuid id PK
    uuid show_id
  }
  shows {
    uuid id PK
  }
  artists {
    uuid id PK
  }
  accounts {
    uuid id PK
  }
~~~

| 테이블 | 제약조건 | 규칙 |
| --- | --- | --- |
| `check_ins` | 기본 키(`ticket_id`) | R32 |
| `check_ins` | 외래 키 (`ticket_id`, `show_id`) → `tickets`(`id`, `show_id`) | R33 |
| `manual_entries` | 외래 키 (`ticket_id`, `show_id`) → `tickets`(`id`, `show_id`) | R33, R34 |
| `outbox_events` | CHECK((`status = 'PENDING'`) = (`payload IS NOT NULL`)), CHECK((`status = 'PENDING'`) = (`processed_at IS NULL`)), CHECK(`attempt_count >= 0`) | R36 |
| `visit_referrals` | 이메일, IP, 기기 식별자, 시각 열을 두지 않는다 | R37 |

- 입장 기록의 기본 키가 티켓이므로 티켓 하나에 입장 기록은 하나다(R32). 검표, 현장 발급, 수동 입장 대조가 모두 이 테이블에 쓰고 `method`로 나눈다. 유형별 입장 현황과 현장 발급 집계가 이 열과 티켓 유형을 센다.
- 복합 외래 키가 입장 기록의 티켓을 같은 공연으로 맞춘다. 다른 공연의 티켓으로 입장 기록을 만들 수 없다.
- 입구는 두지 않는다(D47). 마이그레이션 0014가 `gates`와 `gate_id` 열, 그 복합 외래 키와 `check_ins(show_id, gate_id)` 인덱스를 지우고 인덱스를 `check_ins(show_id)`로 바꿨다([ADR 0012](../adr/0012-check-in-without-gates.md)).
- 수동 입장은 연결이 돌아온 뒤 책임자가 입력한 기록이고, 대조한 결과를 `result`에 남긴다. `CHECKED_IN`이면 같은 트랜잭션에서 티켓을 입장 완료로 바꾸고 `method = 'MANUAL'`인 입장 기록을 넣는다. 이미 입장 완료이거나 취소된 티켓은 바꾸지 않고 `ALREADY_CHECKED_IN`이나 `CANCELED`로 표시한다(R34).
- 책임자가 종이에 무엇을 적을지는 리허설에서 정한다(UC-19). 대조하려면 티켓을 찾아야 하므로 `ticket_id`는 비울 수 없다.
- 알림 작업자는 `status = 'PENDING' AND next_attempt_at <= statement_timestamp()`인 이벤트 가운데 보낼 수 있는 종류를 한 번에 하나씩 `FOR UPDATE SKIP LOCKED`로 가져온다. 메일을 보내는 동안 행 잠금을 쥐고, 보낸 뒤 `status = 'PENDING'`일 때만 `SENT`로 바꾼다(R36). 작업자가 아직 보내지 못하는 종류(#40 전의 `TICKET_ISSUED`)는 `PENDING`으로 남는다.
- 실패하면 `attempt_count`를 올리고 `next_attempt_at`을 미룬다. 기다리는 시간은 30초에서 시작해 네 배씩 늘고 한 시간을 넘지 않는다. 여덟 번째 실패에서 `FAILED`로 멈춘다. 받는 사람이나 메일 내용을 거부한 5xx 응답은 다시 보내도 같으므로 바로 `FAILED`가 된다. 발신자나 로그인 거부, 연결 실패는 설정을 고치거나 메일 서비스가 돌아오면 지나가므로 다시 시도한다.
- 만료된 인증 코드는 보내지 않고 `FAILED`로 멈춘다. 메일 서비스가 오래 멈췄다 돌아와도 쓸 수 없는 코드가 한꺼번에 나가지 않는다.
- 처리를 마친 이벤트는 `payload`를 비운다. 받는 사람 이메일과 인증 코드가 메일을 보낸 뒤 DB에 남지 않는다. `last_error_code`에는 메일 서비스의 오류 코드(`SMTP_451`, `ECONNECTION`)나 작업자가 정한 코드(`EXPIRED`, `INVALID_PAYLOAD`)만 적고 응답 원문은 적지 않는다.
- 발송 대기 이벤트는 다른 테이블을 가리키지 않는다. 작업자가 다른 컨텍스트를 부르지 않도록 메일에 쓸 값을 `payload`에 모두 담는다([공유하는 식별자](contexts.md#공유하는-식별자)).

| `kind` | `payload` | 기록하는 곳 |
| --- | --- | --- |
| `EMAIL_VERIFICATION` | `to`, `verificationCode`, `purpose`(`ACCOUNT`, `SCHOOL`, `ATTENDEE`), `expiresAt` | `auth`의 인증 코드 보내기(UC-01, UC-24–UC-26, UC-30) |
| `TICKET_ISSUED` | #40에서 정한다 | 예매·티켓의 발급(UC-24, UC-25) |
| `CLUB_APPLICATION_DECIDED` | `to`(신청자의 계정 이메일), `clubName`, `status`(`APPROVED`, `REJECTED`), `rejectReason`(반려일 때) | `club`의 신청 결정(UC-30) |

- 인덱스: `check_ins(show_id)`, `manual_entries(show_id)`, `outbox_events(next_attempt_at) WHERE status = 'PENDING'`, `visit_referrals(show_id, artist_id)`.

## 열거형

| 타입 | 값 | 쓰는 열 |
| --- | --- | --- |
| `club_role` | `PRESIDENT`, `OFFICER`, `MEMBER` | `club_members.role` |
| `show_role` | `LEAD`, `STAFF` | `show_participants.role` |
| `verification_purpose` | `ACCOUNT`, `SCHOOL`, `ATTENDEE` | `email_verifications.purpose` |
| `club_application_status` | `PENDING`, `APPROVED`, `REJECTED` | `club_applications.status` |
| `club_genre` | `HIP_HOP`, `BAND`, `DANCE`, `CLASSICAL`, `THEATER`, `MUSICAL`, `VOCAL_CHOIR`, `TRADITIONAL` | `club_applications.genre`, `clubs.genre` |
| `show_status` | `DRAFT`, `PUBLISHED` | `shows.status` |
| `ticketing_mode` | `FREE_GENERAL_ADMISSION`, `NONE` | `shows.ticketing_mode` |
| `show_theme` | `UNDERGROUND` | `shows.theme` |
| `ticket_type` | `GENERAL`, `PERFORMER_INVITE`, `GUEST_INVITE`, `WALK_IN` | `ticket_allocations`, `invite_links`, `tickets` |
| `ticket_status` | `ISSUED`, `CANCELED`, `CHECKED_IN` | `tickets.status` |
| `invite_link_status` | `ACTIVE`, `USED`, `REVOKED` | `invite_links.status` |
| `check_in_method` | `QR`, `WALK_IN`, `MANUAL` | `check_ins.method` |
| `manual_entry_result` | `CHECKED_IN`, `ALREADY_CHECKED_IN`, `CANCELED` | `manual_entries.result` |
| `outbox_event_kind` | `TICKET_ISSUED`, `EMAIL_VERIFICATION`, `CLUB_APPLICATION_DECIDED` | `outbox_events.kind` |
| `outbox_status` | `PENDING`, `SENT`, `FAILED` | `outbox_events.status` |

공연 진행 상태(`SCHEDULED`, `IN_PROGRESS`, `ENDED`)와 아티스트 역할(`ARTIST`)은 저장하지 않으므로 열거형 값이 없다(R49, R53).

값을 더할 때는 `ALTER TYPE ... ADD VALUE` 마이그레이션을 쓴다. 값을 빼거나 바꿀 때는 새 타입을 만들고 열의 값을 옮긴 뒤 이전 타입을 지운다. `club_role`은 권한 모델을 다시 정하면서([ADR 0007](../adr/0007-club-roles.md)), `show_role`과 `show_status`는 마이그레이션 0019에서 이렇게 바꿨다.

## 규칙과 제약조건

[Aggregate와 비즈니스 규칙](../domain/aggregates.md#규칙)에서 제약조건으로 막기로 한 규칙과 이 문서의 제약조건이다.

| 규칙 | 제약조건 | 테이블 |
| --- | --- | --- |
| R1 | UNIQUE(`email`), CHECK(`email = lower(email)`) | `accounts` |
| R2 | 부분 UNIQUE(`club_id`) WHERE `role = 'PRESIDENT'` | `club_members` |
| R3 | 부분 UNIQUE(`show_id`) WHERE `role = 'LEAD'` | `show_participants` |
| R4 | 외래 키 (`club_id`, `account_id`) → `club_members`, (`show_id`, `club_id`) → `shows` | `show_participants` |
| R6 | UNIQUE(`slug`), UNIQUE(`club_id`, `slug`) | `clubs`, `artists` |
| R7 | `artist_id` → `artists` 외래 키(삭제 제한) | `show_artists`, `invite_quotas`, `invite_links`, `booking_referrals`, `visit_referrals` |
| R8 | UNIQUE(`club_id`, `slug`) | `shows` |
| R23 | CHECK(`valid_count <= allocation`) | `ticket_allocations` |
| R27 | UNIQUE(`invite_link_id`) | `tickets` |
| R28 | 부분 UNIQUE(`show_id`, `verified_email`) WHERE `status <> 'CANCELED'` | `tickets` |
| R30 | UNIQUE(`qr_token`) | `tickets` |
| R31 | 기본 키(`show_id`, `key`) | `idempotency_keys` |
| R32 | 기본 키(`ticket_id`) | `check_ins` |
| R37 | 이메일, IP, 기기 식별자, 티켓, 시각 열이 없다 | `booking_referrals`, `visit_referrals` |
| R40 | 부분 UNIQUE(`club_id`) WHERE `disabled_at IS NULL` | `club_join_links` |
| R41 | 외래 키 (`club_id`, `account_id`) → `club_members` ON DELETE SET NULL (`account_id`), UNIQUE(`club_id`, `account_id`) | `artists` |
| R42 | 부분 UNIQUE(`account_id`) WHERE `status = 'PENDING'` | `club_applications` |
| R43 | 부분 UNIQUE(`slug`) WHERE `status = 'PENDING'`, UNIQUE(`slug`) | `club_applications`, `clubs` |
| R44 | CHECK(상태와 결정 열), UNIQUE(`club_id`) | `club_applications` |
| R48 | CHECK(`ends_at IS NULL OR ends_at > starts_at`) | `shows` |
| R58 | CHECK `shows_status_publish_requirements_check`. 공연 값만 막는다 | `shows` |
| R50 | 기본 키(`show_id`, `artist_id`), 같은 `club_id`를 쓰는 두 복합 외래 키 | `show_artists` |
| R59 | CHECK `artists_guest_type_check`, `artists_school_name_check` | `artists` |
| R60 | UNIQUE(`show_id`, `position`), CHECK(`position > 0`). 8장 상한은 공연 행 잠금 | `show_photos` |
| R51 | CHECK `accounts_affiliation_check`(캠퍼스, 학과, 학번이 셋 다 있거나 셋 다 없다) | `accounts` |
| R63 | 기본 키(`campus_id`, `name`), CHECK `departments_name_check`, 외래 키 `accounts_department_fkey` ON UPDATE CASCADE | `departments`, `accounts` |
| R64 | UNIQUE `accounts_phone_key` | `accounts` |
| R54 | 외래 키 (`previous_application_id`, `account_id`) → `club_applications`(`id`, `account_id`) | `club_applications` |
| R57 | 열거형 `club_genre`, NOT NULL | `club_applications`, `clubs` |

조건부 UPDATE, 행 잠금, 버전 비교로 지키는 규칙은 아래 열과 행을 쓴다.

| 수단 | 쓰는 열이나 행 | 규칙 |
| --- | --- | --- |
| 조건부 UPDATE | `email_verifications`의 `verified_at`, `expires_at`, `attempt_count` | R5 |
| 조건부 UPDATE | `phone_verifications`의 `verified_at`, `expires_at`, `attempt_count` | R56 |
| 조건부 UPDATE | `shows`의 `status`, `ticketing_mode`와 공개 조건의 열. 공개는 그 열이 모두 있을 때만, 공개한 공연의 수정은 그 열을 비우지 않을 때만 바꾼다 | R9, R10, R58 |
| 조건부 UPDATE | 일반 예매와 현장 입장 유형 행의 `valid_count` | R23 |
| 조건부 UPDATE | `invite_links`의 `status`, `expires_at` | R27 |
| 조건부 UPDATE | `tickets.status`. 검표와 대조는 `show_id`도 조건에 넣는다 | R29, R33, R34 |
| 조건부 UPDATE | `outbox_events.status` | R36 |
| 조건부 UPDATE | `club_applications.status` | R44 |
| DB 시각 비교 | `inventories.booking_opens_at` | R26 |
| advisory lock | 동아리마다 하나인 구성원 변경 잠금. 역할과 구성원을 바꾸는 요청이 역할을 읽기 전에 얻는다 | R2–R4, R38–R40 |
| advisory lock | 휴대전화 번호마다, 이메일마다 하나인 인증 문자 잠금. 번호 → 이메일 순으로 얻은 뒤 지난 하루의 인증 행을 센다 | R65 |
| 행 잠금 | 아티스트에 연결할 `club_members` 행(`FOR KEY SHARE`) | R41 |
| 행 잠금 | 고칠 `artists` 행 | R45, R59 |
| 행 잠금 | 결정할 `club_applications` 행 | R44 |
| 행 잠금 | 라인업을 바꿀 공연의 `shows` 행(`FOR NO KEY UPDATE`) | R50, 정할 것 16 |
| 행 잠금 | 공개할 공연의 `shows` 행(`FOR NO KEY UPDATE`)과 티켓 배정을 저장할 공연의 `shows` 행(`FOR SHARE`). 둘이 부딪혀 한쪽이 기다린다 | R58 |
| 행 잠금 | `inventories` 행 | R22 |
| 행 잠금 | 초대 유형의 `ticket_allocations` 행 | R23, R24 |
| 같은 트랜잭션 | `tickets`와 `ticket_allocations.valid_count` | R25 |
| 같은 트랜잭션 | `tickets.status`와 `check_ins` | R32 |
| 같은 트랜잭션 | 티켓, 이메일 인증, 신청 결정과 `outbox_events` | R35 |
| 같은 트랜잭션 | 신청 승인과 `clubs`, 대표 `club_members` | R2, R44 |
| 서비스 코드 | 계정에 연결한 `artists` 행을 고치는 요청의 계정과 `artists.account_id`. 그 행을 잠근 뒤 비교한다 | R45 |

이 문서에서 더한 제약조건도 있다. 코드가 틀려도 상태와 값이 어긋나지 않게 한다.

| 제약조건 | 막는 것 |
| --- | --- |
| `shows`의 공개 조건과 상태·시각 CHECK | 일정, 공연장, 공연 소개, 안내, 유의사항 중 하나라도 없이 공개된 공연, 상태와 맞지 않는 공개 시각 |
| `shows`의 일정 CHECK | 시작보다 이르거나 같은 종료 예정 시각 |
| `tickets`의 유형별 CHECK | 인증 이메일이 없어 R28을 비켜 가는 예매 티켓, 이메일이 있는 현장 입장 티켓, 초대 링크가 없는 초대권 |
| `invite_links`의 유형 CHECK | 출연자가 없는 출연자 초대 링크, 일반 예매 유형의 초대 링크 |
| 같은 공연을 맞추는 복합 외래 키 | 다른 동아리의 구성원에게 준 공연 역할, 다른 공연의 티켓으로 쓴 입장 기록, 다른 공연이나 유형의 초대 링크로 발급한 티켓 |
| 같은 계정을 맞추는 이전 신청 외래 키 | 다른 계정의 반려된 신청을 바탕으로 낸 다시 신청 |
| 이메일 소문자 CHECK | 대소문자만 바꿔 R1, R28을 비켜 가는 일 |
| `outbox_events`의 상태 CHECK | 처리를 마친 뒤에도 남은 메일 내용 |
| `club_applications`의 상태·결정 CHECK | 결정한 사람이 없는 승인과 반려, 이유 없는 반려, 동아리 없는 승인 |
| 학교 메일 CHECK | `.ac.kr`로 끝나지 않거나 대문자가 섞인 학교 메일 |

## 잠금과 외래 키

- 잠그는 행(재고 루트, 유형 행, 고칠 아티스트 프로필)은 `SELECT ... FOR NO KEY UPDATE`로 잠근다. 다른 테이블에 행을 넣을 때 외래 키 검사는 가리키는 행에 `FOR KEY SHARE` 잠금을 건다. 이 잠금은 `FOR UPDATE`와 부딪히고 `FOR NO KEY UPDATE`와는 부딪히지 않는다.
- 예: 회수가 일반 예매 유형 행을 잠근 동안에도 일반 예매는 그 행을 가리키는 티켓을 넣고, 마지막 조건부 UPDATE에서만 기다린다. `FOR UPDATE`로 잠그면 티켓을 넣는 순간부터 기다린다.
- 역할과 구성원을 바꾸는 요청(구성원 추가, 가입 링크 만들기·끄기·가입, 임원진 지정·해제, 대표 넘기기, 방출, 공연 만들기, 공연 대표 바꾸기, 공연 참여자 지정·해제)은 동아리마다 하나인 트랜잭션 단위 advisory lock을 먼저 얻고 역할을 읽는다. 잠금을 기다리는 동안 역할이 바뀐 행은 그 전에 시작한 쿼리의 결과에 반영되지 않기 때문이다([동아리 역할과 공연 역할 변경](../domain/aggregates.md#동아리-역할과-공연-역할-변경)).
- 대표 넘기기는 대표 행을 `OFFICER`로 바꾼 뒤 대상 행을 `PRESIDENT`로 바꾼다. 부분 UNIQUE 인덱스는 행을 바꿀 때마다 바로 검사하므로, 순서를 거꾸로 하면 대표가 둘이 되는 순간 거부된다. 공연 대표 바꾸기도 이전 `LEAD` 행을 지운 뒤 새 행을 넣는다.
- 방출은 그 계정의 `show_participants`를 지운 뒤 `club_members` 행을 지운다. 공연 참여자를 남긴 채 지우면 외래 키가 막는다(R4). 같은 삭제가 `artists.account_id`를 비운다(R41).
- 아티스트에 계정을 연결할 때는 그 `club_members` 행을 `FOR KEY SHARE`로 잠근 뒤 구성원인지 본다. 외래 키 검사가 걸 잠금을 먼저 거는 것이라 역할 변경(`FOR NO KEY UPDATE`)과는 부딪히지 않고 방출의 삭제만 기다린다.
- 잠금 순서는 [Aggregate와 비즈니스 규칙](../domain/aggregates.md#잠금-순서)을 따른다. 같은 종류의 행은 식별자 순으로 잠근다. 공연 행과 재고 루트를 함께 잠그는 요청(티켓 배정 저장)은 공연 행을 먼저 잠근다.
- 외래 키는 컨텍스트를 넘어도 둔다([호출 규칙](contexts.md#호출-규칙)). 외래 키를 걸려고 다른 컨텍스트의 테이블 정의를 import하는 것은 허용하지만 그 테이블을 쿼리하지는 않는다.
- 삭제는 기본으로 막는다(NO ACTION). 예외는 하나다. 방출할 때 프로필의 계정 연결만 비우는 `artists`(`club_id`, `account_id`)는 `SET NULL (account_id)`다. 열을 적지 않으면 `club_id`까지 비우려 해 NOT NULL에 걸린다.

## 개인정보와 공연 복제

### 개인정보

| 테이블 | 열 | 누구의 정보 | 다루는 방법 |
| --- | --- | --- | --- |
| `accounts` | `email`, `name`, `photo_key`, `password_hash`, `phone`, `birth_date`, `campus_id`, `department`, `admission_year` | 계정 주인(관객, 대표, 임원진, 부원, STAGE 관리자) | 관객 API에 넣지 않는다. 생년월일은 본인 응답에만, 휴대전화 번호는 본인 응답과 그 계정이 티켓을 가진 공연의 예매 명단에만, 학교 소속은 같은 동아리 구성원의 운영 응답에만 담는다(R51). 로그에 남기지 않는다. 비밀번호는 해시만 저장한다. 목적과 보관 기간은 [개인정보 항목](../planning/README.md#개인정보-항목)을 따른다 |
| `club_applications` | `school_email`, `note`, `president_post_link`, `account_id` | 신청자 | 신청자 본인의 운영 API와 관리자 API에만 쓴다. 동아리 응답과 관객 API에 넣지 않는다 |
| `account_sessions` | `token_hash` | 대표, 임원진, 부원 | 세션 토큰은 해시만 저장한다. 끝난 세션은 다음 로그인 때 지운다 |
| `email_verifications` | `email` | 계정을 만드는 사람, 동아리 등록 신청자, 관객 | 응답에 넣지 않는다. 인증 비밀값은 해시만 저장한다 |
| `phone_verifications` | `email`, `phone` | 계정을 만드는 사람, 번호를 바꾸는 계정 주인 | 응답과 로그에 넣지 않는다. 인증 비밀값은 해시만 저장한다. 보관 기간은 #184에서 정한다 |
| `tickets` | `verified_email` | 관객 | 관객 API와 QR에 넣지 않는다. 운영 API에서는 그 동아리 임원진의 예매 명단에만 나온다 |
| `outbox_events` | `payload` | 관객, 계정을 만드는 사람, 동아리 등록 신청자 | 알림 작업자만 읽고, 처리를 마치면 비운다 |
| `artists` | `name`, `photo_key`, `bio`, `instagram_handle`, `account_id` | 출연자 | 사진과 소개는 사진·소개 공개가, 인스타그램 아이디는 인스타그램 공개가 있을 때만 관객 API에 넣는다. 연결한 계정은 운영 API에만 쓴다 |

- IP와 기기 식별자는 어느 테이블에도 저장하지 않는다. 인증 문자의 접속 주소 제한(R65)도 API 프로세스 메모리에서만 센다. 관객도 회원 계정으로 예매하게 되면(D16, #35) 관객의 본명과 휴대전화 번호는 계정 프로필에만 있고 티켓에는 복사하지 않는다. 그 전까지 관객은 인증 이메일로만 구분한다.
- 이미지는 메타데이터 없이 다시 저장한다. 휴대폰 사진에 담긴 위치(GPS)와 기기 정보는 이미지 저장소에 남지 않는다. 버킷은 공개하지 않고, 응답에는 두 시간 뒤 만료되는 서명된 주소만 담는다([ADR 0009](../adr/0009-image-upload.md)).
- 입장 기록, 수동 입장, 초대 링크, 가입 링크의 계정 열은 누가 기록했는지 남긴다. 이 티켓 처리 기록은 그대로 남긴다(ADR 0010). 운영 API에서만 쓴다.
- 관객 정보를 지우는 일정은 [기획서 14장](../planning/README.md#남은-질문)의 남은 질문이다. 정하면 `tickets.verified_email`, `email_verifications`, 처리하지 못한 `outbox_events`, 요청 키를 정리하는 방법을 이 문서에 더한다. 인증 이메일을 비우면 `tickets`의 유형별 CHECK도 함께 고친다.
- 결정이 난 신청의 학교 메일과 신청 메모를 언제 지울지도 같은 일정과 함께 정한다. 지우면 `club_applications`의 학교 메일 CHECK를 함께 고친다.

### 공연 복제

공연 복제(이후)는 지난 공연을 새 공연의 초안으로 만든다. [기획서 7장](../planning/README.md#공개-범위와-기록)에 따라 관객 명단, 예매 기록, 초대 링크, 공연 참여자는 복사하지 않는다. 복제 기능을 만들 때 이 표에서 시작한다.

| 테이블 | 복제 | 새 공연의 값 |
| --- | --- | --- |
| `shows` | 복사한다 | 새 식별자와 주소, `DRAFT`. `starts_at`, `ends_at`, `published_at`은 비운다 |
| `show_artists` | 복사한다 | 같은 아티스트와 순서 |
| `show_photos` | 복사하지 않는다 | 지난 공연의 사진 |
| `inventories`, `ticket_allocations` | 복사한다 | 정원과 배정량만. `valid_count`는 0, `booking_opens_at`은 비운다 |
| `invite_quotas` | 복사한다 | 그대로 |
| `show_participants` | 복사하지 않는다 | 복제한 대표가 공연 대표를 정한다(UC-04) |
| `tickets`, `idempotency_keys` | 복사하지 않는다 | 관객 명단과 예매 기록 |
| `invite_links` | 복사하지 않는다 | — |
| `check_ins`, `manual_entries` | 복사하지 않는다 | 지난 공연의 입장 기록 |
| `booking_referrals`, `visit_referrals` | 복사하지 않는다 | 지난 공연의 유입 |
| `outbox_events` | 복사하지 않는다 | 공연을 가리키지 않는다 |

## 정합성 점검 쿼리

동시성 테스트가 끝나면 아래 쿼리로 저장된 상태를 확인한다([검증 시나리오](../../tests/scenarios/README.md)). 모두 결과가 없어야 한다.

~~~sql
-- R2: 동아리마다 대표는 정확히 한 명이다.
SELECT c.id
FROM clubs AS c
LEFT JOIN club_members AS m ON m.club_id = c.id AND m.role = 'PRESIDENT'
GROUP BY c.id
HAVING count(m.account_id) <> 1;

-- R3: 공연마다 공연 대표는 정확히 한 명이다.
SELECT s.id
FROM shows AS s
LEFT JOIN show_participants AS p ON p.show_id = s.id AND p.role = 'LEAD'
GROUP BY s.id
HAVING count(p.account_id) <> 1;

-- R22: 배정량 합이 정원을 넘지 않는다.
SELECT i.show_id
FROM inventories AS i
JOIN ticket_allocations AS a ON a.show_id = i.show_id
GROUP BY i.show_id, i.capacity
HAVING sum(a.allocation) > i.capacity;

-- R25: 유형 행의 유효 티켓 수가 실제 유효 티켓 수와 같다.
SELECT a.show_id, a.ticket_type
FROM ticket_allocations AS a
LEFT JOIN tickets AS t
  ON t.show_id = a.show_id AND t.ticket_type = a.ticket_type AND t.status <> 'CANCELED'
GROUP BY a.show_id, a.ticket_type, a.valid_count
HAVING a.valid_count <> count(t.id);

-- R31: 커밋된 요청 키는 티켓을 가리킨다.
SELECT show_id, key
FROM idempotency_keys
WHERE ticket_id IS NULL;

-- R32: 입장 완료인 티켓과 입장 기록이 있는 티켓이 같다.
SELECT t.id
FROM tickets AS t
LEFT JOIN check_ins AS c ON c.ticket_id = t.id
WHERE (t.status = 'CHECKED_IN') <> (c.ticket_id IS NOT NULL);
~~~

## Drizzle 스키마

이 문서의 테이블과 제약조건을 옮긴 파일이다. 경로는 apps/api 기준이다.

| 대상 | 위치 |
| --- | --- |
| 테이블과 열거형 | 그 데이터를 가진 컨텍스트 폴더의 `{컨텍스트}.schema.ts`. 예매·티켓은 `src/ticketing/ticketing.schema.ts`다. `src/database/schema.ts`가 모아 내보낸다 |
| 공통 열과 CHECK | `src/database/columns.ts`. 식별자, 시각, 주소 형식, 소문자 이메일 |
| 생성한 마이그레이션 | `drizzle/0000_initial_schema.sql`, `drizzle/0002_account_sessions.sql` |
| 직접 고친 마이그레이션 | `drizzle/0023_artist_consents.sql`. 두 공개 동의 열을 지우기 전에 둘 다 참인 행만 사진·소개 공개로 옮긴다. `drizzle/0020_school_list.sql`. 생성한 DDL 뒤에 `scripts/school-seed.ts`로 만든 학교 시드를 붙였다. `drizzle/0021_departments.sql`. 생성한 DDL 뒤에 `scripts/department-seed.ts`로 만든 학과 시드를 붙였다. `drizzle/0019_retire_cue_sheet.sql`. 지우기 전에 저장한 아티스트 역할을 라인업으로, 저장한 `ENDED`를 `PUBLISHED`로 옮긴다. 0001이 만든 무대 순번 제약조건과 진행 이력 트리거는 0019가 테이블과 함께 지웠다 |
| 제약조건 테스트 | `test/db/constraints.test.ts`. 트랜잭션마다 롤백한다 |

- 그림에 적지 않은 NULL 허용은 이렇게 정했다. 조건이 붙은 열(공개할 때 필요, 출연자 초대만, 현장 발급은 없음, 초대권의 `invite_link_id`), 선택 입력(소개, 장소 안내, 유의사항, 포스터, 사진, 포인트 컬러), 나중에 채우거나 비우는 열(`verified_at`, `published_at`, `used_at`, `revoked_at`, `canceled_at`, `processed_at`, `booking_opens_at`, `last_error_code`, `payload`)과 요청 키의 `ticket_id`는 NULL을 허용한다. 나머지는 NOT NULL이다.
- 상태 열의 기본값은 첫 상태(`DRAFT`, `ACTIVE`, `ISSUED`, `PENDING`)다. 횟수, 배정량, 유효 티켓 수는 0, 공개 동의는 거짓, 테마는 `UNDERGROUND`다. 예매 방식, 정원, 초대 한도에는 기본값이 없다.
- 행을 만든 시각(`created_at`, `issued_at`, `checked_in_at`)과 `next_attempt_at`의 기본값은 `now()`다. `updated_at`은 Drizzle이 UPDATE할 때 `now()`로 바꾼다.
- UUID v7 식별자는 Drizzle이 넣으므로 SQL로 직접 넣는 행은 식별자를 함께 넣는다. 유입 테이블의 UUID v4는 DB 기본값 `gen_random_uuid()`다.

## 정한 것

다른 문서에서 ERD 설계로 미룬 질문의 결정이다.

| 질문 | 결정 | 이유 |
| --- | --- | --- |
| 식별자 형식([공유하는 식별자](contexts.md#공유하는-식별자)) | API가 만드는 UUID v7. 유입만 UUID v4 | 관객 API와 관객 기기에 남는 ID가 다른 공연의 수나 발급 순서를 드러내지 않는다. 넣기 전에 ID를 알아 같은 트랜잭션의 발송 대기 이벤트에 담는다. UUID v4보다 인덱스에 차례로 쌓인다 |
| DB 이름과 테이블 단·복수형([표기 규칙](../domain/glossary.md#표기-규칙)) | snake_case. 테이블은 복수형 | 테이블이 행의 모음이라는 뜻이 드러나고 `user`, `order` 같은 예약어와 겹치지 않는다. 코드는 Drizzle의 `casing` 설정으로 camelCase를 쓴다 |
| 시간 단위 | 시각은 `timestamptz`, 길이는 초 단위 정수 | `interval`은 JavaScript 값으로 옮기기 번거롭다 |
| 재고 루트를 공연 행에 합칠지([Aggregate 목록](../domain/aggregates.md#aggregate-목록)) | 합치지 않고 `inventories`로 둔다. 같이 두던 큐시트 루트 `cue_sheets`는 #153에서 지웠다 | 재고는 예매·티켓의 데이터라서 공연 행에 두면 예매·티켓이 공연의 테이블을 쓴다. 티켓 없는 공연에는 재고 행이 없다 |
| 요청 키 보관 기간([같은 요청 재전송](../domain/aggregates.md#같은-요청-재전송)) | 공연이 끝날 때까지 지우지 않는다. 끝난 뒤에는 관객 정보와 함께 정리한다 | 취소한 뒤 늦게 도착한 재전송도 막아야 한다. 키 행에는 이메일이 없고 성공한 요청 한 건에 한 행만 생긴다. 공연이 끝나면 발급이 없으므로 더 쓰이지 않는다 |
| 로그인 방식 | 이메일과 비밀번호. 비밀번호는 argon2id 해시로 저장한다 | 공연 당일 메일이 늦어도 스태프가 로그인한다. 이메일 인증은 계정을 만들 때 한 번 한다 |
| STAGE 관리자를 나타내는 방법 | `stage_admins` 테이블. 계정 열이나 동아리 역할에 넣지 않는다 | 동아리 역할과 섞이지 않는다. 계정을 고치는 경로가 관리자 여부를 바꿀 일이 없다 |
| 동아리 등록 신청과 동아리를 한 테이블에 둘지 | 나눈다. 신청 행은 결정 뒤에도 남고, 승인된 신청은 만든 동아리를 가리킨다 | 동아리 테이블에 대기와 반려 상태가 섞이면 모든 동아리 조회가 상태를 걸러야 한다. 학교 메일과 반려 기록이 동아리 응답에 섞이지 않는다 |
| 계정 프로필을 따로 둘지 | `accounts`의 열로 둔다 | 계정마다 하나이고 계정과 함께 읽는다. 아티스트 프로필과 달리 동아리에 속하지 않는다 |
| 휴대전화 번호와 생년월일을 NOT NULL로 둘지(ADR 0018) | 두지 않는다. 비어 있으면 보완 필요다 | 문자를 보내지 못한 날에도 가입을 마치고, #155 전에 만든 계정이 있다. 예매와 초대 링크 사용 전에 확인한다 |
| 학과에 식별자를 둘지(ADR 0017) | 두지 않고 (`campus_id`, `name`)을 기본 키로 한다 | 이름이 캠퍼스 안에서 하나라 이름이 곧 키다. 계정은 학과 이름을 그대로 저장해 읽을 때 조인하지 않고, 이름을 고치면 외래 키가 계정까지 바꾼다. 시드 1만 3천여 행에 식별자를 붙이지 않아 마이그레이션도 작다 |
| 공연 진행 상태를 저장할지(ADR 0010) | 저장하지 않고 응답할 때 계산한다 | 일정만으로 정해지는 값이라 저장하면 예약 작업이 필요하고 일정을 바꿀 때 어긋날 수 있다 |

## 다시 볼 것

- PostgreSQL 18로 올리면 UUID v7을 DB 기본값 `uuidv7()`로 만든다.
- 인증 이메일당 유효 티켓 한 장(R28)은 같은 메일함으로 가는 다른 주소(`+` 별칭)까지 막지 못한다. 회원 예매(D16)로 R28을 계정 기준으로 바꾸면(#35) 같은 문제가 계정 가입으로 옮겨 간다. 실제 공연에서 문제가 되면 이메일 정규화 규칙을 정한다.
- 관객 정보 삭제 일정이 정해지면 개인정보 열의 정리 방법을 더한다.
- 보완 필요 계정이 모두 보완을 마치고 문자 발송이 안정되면 휴대전화 번호와 생년월일을 NOT NULL로 바꿀지 다시 본다([ADR 0018](../adr/0018-phone-verification.md)).
