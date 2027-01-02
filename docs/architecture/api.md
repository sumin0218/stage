# API 설계

[OpenAPI 명세](openapi.yaml)의 모든 경로에 함께 적용하는 규칙이다. 경로마다의 요청과 응답은 명세에 있다. 용어는 [도메인 용어 사전](../domain/glossary.md)을, 규칙 번호(R1–R51)는 [Aggregate와 비즈니스 규칙](../domain/aggregates.md)을, 유스케이스 번호는 [요구사항과 유스케이스](../domain/use-cases.md)를 따른다. 결정 이유와 검토한 대안은 [ADR 0006](../adr/0006-api-contract.md)에 있다.

> **2026-12-30 범위 변경([ADR 0010](../adr/0010-scope-without-live-progress.md)):** 큐시트, 무대 진행, 실시간 진행 화면, 공연 종료 명령은 제품에서 뺐고, #153에서 경로, 스키마, 오류 코드, 테이블을 지웠다. 명세에는 지금 구현과 계획이 함께 있으므로 경로마다 [구현 상태](#경로의-구현-상태)를 적었다. 공연 상태는 [공연 일정과 상태](#공연-일정과-상태)의 규칙으로 보여 준다.

## 경로 규칙

- 관객 API는 `/public`, 운영 API는 `/studio`, 관리자 API는 `/admin`으로 시작한다([관객 API와 운영 API](contexts.md#관객-api와-운영-api)). 상태 확인 경로 `/actuator/health`, `/readyz`는 그대로 둔다.
- 경로에 버전을 넣지 않는다. 세 앱이 한 저장소에서 같은 명세로 만든 타입을 쓰고 함께 배포된다.
- 경로의 리소스 이름은 kebab-case 복수형이다(`/invite-links`, `/check-ins`). 경로 변수와 JSON 필드는 용어 사전의 코드 이름을 camelCase로 쓴다(`{showId}`, `startsAt`).
- 공연 페이지와 출연자 페이지만 주소로 찾는다(`/public/clubs/{clubSlug}/shows/{showSlug}`). 나머지 경로는 응답에 담긴 `showId` 같은 식별자로 부른다.
- 상태를 바꾸는 명령은 대상 아래의 동사 경로에 POST로 보낸다(`/publish`, `/approve`, `/cancel`). 동사는 용어 사전의 동작 이름이다.
- QR 토큰, 초대 링크 토큰, 가입 링크 토큰, 인증 코드, 인증 토큰, 세션 토큰, 이메일은 API의 경로와 쿼리에 넣지 않고 본문이나 헤더로 보낸다. 접근 로그에 남지 않게 하기 위해서다.
- 시각은 ISO 8601 문자열이다. 응답은 UTC(`2026-12-26T10:30:00Z`)로 주고, 요청은 오프셋이 있는 값만 받는다. 스튜디오는 한국 시간 입력을 `+09:00`으로 보낸다(`2026-12-26T19:30:00+09:00`). 오프셋이 없으면 `VALIDATION_FAILED`다. 길이는 초 단위 정수다.
- 만들면 201, 명령과 조회는 200, 지우면 204로 답한다. 요청 키나 인증 이메일로 이미 있던 티켓을 돌려줄 때는 200이다.
- 예매 명단은 커서로 나눈다(`cursor`, `limit`, `nextCursor`). 구성원 목록은 화면이 쪽 번호로 넘기므로 `page`로 열 명씩 나누고, `page`를 빼면 모두 준다. 나머지 목록은 공연 하나나 동아리 하나 크기라 한 번에 준다.

## 인증과 권한

두 웹 앱은 서버에서 API를 부른다([실행 구조](README.md)). 세션 토큰과 인증 토큰은 웹 서버가 httpOnly, Secure, SameSite=Lax 쿠키에 담아 두고 API 요청의 `Authorization: Bearer` 헤더로 옮긴다. 브라우저 스크립트, URL, 분석 로그에는 넣지 않는다. API는 쿠키를 읽지 않으므로, 쿠키를 받는 웹 서버가 요청의 Origin을 확인한다. 브라우저가 API에 직접 연결하는 곳은 없다. 토큰 없이 직접 연결하던 실시간 진행 화면은 범위에서 뺐다(ADR 0010).

| 대상 | 받는 방법 | 담는 곳 | 만료 |
| --- | --- | --- | --- |
| 관객 (D16, 계획) | 계획한 관객 경로(예매, 초대 링크 사용, 다시 열기, 취소)는 아직 이메일 인증 토큰(`attendeeVerification`)으로 적혀 있다. 그 토큰을 받는 관객 인증 경로는 #153에서 지웠고, 회원 예매(#33, #35)에서 계정의 세션 토큰으로 바꾼다 | 예매, 초대 링크 사용, 다시 열기, 취소 | — |
| 운영진과 스태프 | 로그인으로 받은 세션 토큰 | `/studio`의 나머지 경로 | 마지막으로 쓴 뒤 7일, 로그인한 뒤 30일 가운데 이른 때 |
| STAGE 관리자 | 운영진과 같은 세션 토큰 | `/admin` 경로 | 운영진과 같다 |
| 계정을 만드는 사람 | 이메일 인증으로 받은 인증 토큰 | 계정 만들기 요청의 본문 | 인증 코드를 확인한 뒤 30분 |
| 동아리 등록 신청자 | 학교 메일 인증으로 받은 인증 토큰 | 동아리 등록 신청 요청의 본문. 세션 토큰도 함께 담는다 | 인증 코드를 확인한 뒤 30분. 신청을 넣으면 끝난다 |
| 가입 링크로 들어오는 계정 | 임원진이 단체 대화방에 올린 가입 링크의 토큰 | 가입 링크 확인과 가입 요청의 본문. 세션 토큰도 함께 담는다 | 임원진이 끄거나 새 링크를 만들 때까지 |

### 이메일 인증

> **2026-12-29 변경 예정(D16, D17):** 관객은 LIVE와 STUDIO가 함께 쓰는 STAGE 계정으로 로그인해 예매하고, 유효 티켓은 공연마다 계정당 한 장이다. 아래의 인증 이메일 기준 설명은 #33(LIVE 회원 가입과 로그인)과 #35(회원 일반 예매)에서 계약, 스키마, 코드와 함께 계정 기준으로 바꾼다. 결정은 [유스케이스](../domain/use-cases.md#정한-운영-방식), 바뀌는 범위는 [시안 정합화](../planning/design-alignment.md#9-api와-데이터-변경)에 있다.

이메일 인증은 링크가 아니라 여섯 자리 인증 코드로 한다(A2를 정했다).

~~~mermaid
sequenceDiagram
  participant W as 운영진 웹 서버
  participant A as API
  participant M as 알림 작업자
  W->>A: POST /studio/email-verifications {email}
  A-->>W: 202 {verificationId, expiresAt, resendAvailableAt}
  A--)M: 발송 대기 이벤트 EMAIL_VERIFICATION
  M--)W: 인증 메일(인증 코드)
  W->>A: POST /studio/email-verifications/{verificationId}/confirm {verificationCode}
  A-->>W: 200 {verificationToken, expiresAt}
  W->>A: POST /studio/accounts {verificationToken, name, password}
~~~

- 인증 코드는 10분 동안 다섯 번까지 입력할 수 있다(R5). 틀리면 남은 횟수를 알린다.
- 같은 이메일의 인증 요청은 60초에 한 번, 24시간에 열 번까지 받는다. 넘으면 `RATE_LIMITED`와 `Retry-After`로 답한다. 새 코드를 보내면 그 이메일의 확인 전 코드는 모두 만료된다. 이메일 하나를 노려 코드를 맞히는 시도를 하루 50번 안으로 묶는다.
- 요청 수는 용도(`ACCOUNT`, `SCHOOL`, `ATTENDEE`)와 이메일마다 센다. 같은 용도와 이메일의 요청은 트랜잭션 단위 advisory lock으로 하나씩 처리하므로, 동시에 보낸 요청이 함께 한도를 지나가지 못한다.
- 확인 요청은 시도 횟수를 먼저 하나 올린 뒤 코드를 비교한다. 동시에 보낸 확인 요청도 한 번씩 세므로 다섯 번을 넘지 않는다.
- 인증 코드는 비밀번호처럼 argon2id 해시로 저장한다. 경우의 수가 10⁶뿐이라 빠른 해시는 새어 나간 표에서 바로 되돌릴 수 있지만, argon2id로는 코드가 살아 있는 10분 안에 되돌리기 어렵다. 인증 토큰은 32바이트 난수를 담아 SHA-256으로 충분하다.
- 확인에 성공하면 인증 행의 코드 해시를 인증 토큰의 해시로 바꾸고 만료 시각을 30분 뒤로 옮긴다([ERD](erd.md#계정과-권한-동아리)). 인증 토큰은 인증 ID를 담고 있어 서버가 기본 키로 행을 찾는다.
- 인증 토큰은 만료 전까지 여러 번 쓴다. 예매한 뒤 바로 다시 열거나 취소할 수 있다.
- 계정 인증(`ACCOUNT`)의 토큰은 계정 만들기에서만, 학교 메일 인증(`SCHOOL`)의 토큰은 동아리 등록 신청에서만 쓴다. 관객 인증(`ATTENDEE`)의 경로는 #153에서 지웠다. 용도 값은 회원 예매(#35)에서 정리한다.
- 학교 메일 인증은 로그인한 계정만 요청하고, 학교 목록에 등록한 메일 도메인이나 그 아래 도메인(예 `mail.khu.ac.kr`)의 주소가 아니면 `NOT_SCHOOL_EMAIL`로 답한다(D56, R61). 인증 토큰은 신청을 넣는 트랜잭션에서 만료시켜 한 번만 쓴다(R5). 만료됐거나 이미 쓴 토큰은 `VERIFICATION_EXPIRED`다. 세션은 살아 있으므로 `UNAUTHENTICATED`로 답하지 않는다.
- 계정 인증 요청은 계정이 있는 이메일이면 `EMAIL_ALREADY_REGISTERED`로 답해 로그인으로 안내한다(UC-01).

### 휴대전화 인증

휴대전화 번호도 여섯 자리 인증 코드로 확인한다(D49, R56). 문자는 인증 행을 넣은 요청 안에서 바로 보낸다([ADR 0018](../adr/0018-phone-verification.md)).

~~~mermaid
sequenceDiagram
  participant W as 운영진 웹 서버
  participant A as API
  participant S as 문자 발송(SOLAPI)
  W->>A: POST /studio/phone-verifications {phone, verificationToken}
  A->>S: 인증 문자(인증 코드)
  A-->>W: 202 {verificationId, expiresAt, resendAvailableAt}
  W->>A: POST /studio/phone-verifications/{verificationId}/confirm {verificationCode}
  A-->>W: 200 {verificationToken, expiresAt}
  W->>A: POST /studio/accounts {…, phoneVerificationToken}
~~~

- 가입 중에는 이메일 인증 토큰을 담아 `POST /studio/phone-verifications`로, 로그인한 계정은 `POST /studio/me/phone-verifications`로 요청한다. 인증 행에는 그 이메일이나 계정의 이메일을 적고, 휴대전화 토큰은 같은 이메일의 계정에만 쓴다. 가입의 이메일 토큰이 없거나 만료됐으면 401 `UNAUTHENTICATED`다.
- 번호는 숫자만 남겨 `01[016789]`로 시작하는 10–11자리만 받는다. `010-1234-5678`과 `01012345678`은 같은 번호다. 응답과 저장은 숫자만이다.
- 인증 코드는 3분 동안 다섯 번까지 입력할 수 있고, 인증 토큰은 30분이다. 새 코드를 보내면 그 번호의 확인 전 코드는 모두 만료된다. 확인은 이메일 인증과 같다.
- 다른 계정이 가진 번호면 문자를 보내지 않고 409 `PHONE_ALREADY_REGISTERED`다(R64). 자기 계정의 번호와 같은 번호도 보내지 않는다. 바꿀 것이 없기 때문이다(400 `VALIDATION_FAILED`, `phone`).
- 같은 번호로 60초에 한 번·하루 다섯 번, 같은 이메일로 하루 열 번, 같은 접속 주소로 한 시간에 스무 번까지 보낸다. 넘으면 429 `RATE_LIMITED`와 `Retry-After`다(R65). 번호와 이메일은 트랜잭션 단위 advisory lock을 번호, 이메일 순으로 얻은 뒤 센다. 접속 주소는 저장하지 않고 API 프로세스 메모리에서 센다. 운영진 웹 서버는 관객 주소를 `X-Forwarded-For`로 넘긴다.
- 문자를 보낼 수 없으면 503 `SMS_UNAVAILABLE`이다. 발송 어댑터가 없거나(`SMS_PROVIDER` 미설정), 오늘 보낸 수가 `SMS_DAILY_LIMIT`에 이르렀거나(오전 9시 기준), SOLAPI가 접수하지 않은 경우다. 인증 행은 남지 않아 제한에 세지 않는다. 화면은 번호 없이 가입을 마치게 한다.
- 받는 번호, 인증 코드, SOLAPI 응답 원문은 로그에 남기지 않는다. 실패는 SOLAPI의 오류 코드만 남긴다(ADR 0014).

### 운영진 로그인

- 계정은 계정 인증 토큰, 이름, 비밀번호로 만들고 바로 로그인한다(UC-01). 비밀번호는 argon2id 해시로만 저장한다.
- 로그인하면 세션 토큰을 받는다. QR 토큰처럼 32바이트 보안 난수를 base64url로 쓴 43자이고, 서버는 해시만 저장한다.
- 사용 시각은 한 시간에 한 번까지만 갱신한다. 공연 당일 계속 쓰는 동안에는 만료되지 않는다.
- 로그아웃하면 세션을 지운다. 다른 기기의 세션은 남는다.
- 로그인 실패가 이어지면 `RATE_LIMITED`로 늦춘다. 공연 당일 다른 사람이 일부러 틀려 스태프를 막지 못하도록 이메일 하나만 보고 잠그지 않는다. 같은 이메일과 같은 클라이언트 주소에서 15분 안에 다섯 번 시도하면, 그 가운데 가장 오래된 시도가 15분이 될 때까지 막는다. 시도는 비밀번호를 확인하기 전에 세므로 동시에 보낸 시도도 다섯 번을 넘지 않는다. 맞는 비밀번호로 로그인하면 그 이메일과 주소의 기록을 지운다.
- 시도 기록은 API 프로세스의 메모리에 두고 DB와 로그에는 남기지 않는다. API를 여러 대로 늘리면 각자 센다.
- 클라이언트 주소는 운영진 웹 서버가 넘긴 `X-Forwarded-For`에서 읽는다. API는 환경 변수 `TRUST_PROXY`에 적은 주소(운영진 웹 서버와 그 앞의 프록시)가 보낸 이 헤더만 믿는다([로컬 실행과 점검](../operations/README.md)).
- 계정이 없는 이메일도 가짜 해시와 비교해 틀린 비밀번호와 같은 시간이 걸리게 한다. 응답 시간으로 계정이 있는 이메일을 알아내지 못하게 하기 위해서다. 두 경우 모두 `INVALID_CREDENTIALS`다.
- 세션은 [ERD](erd.md#계정과-권한-동아리)의 `account_sessions`에 한 행씩 저장한다. 같은 계정이 다시 로그인하면 끝난 세션을 지운다.

### 공연별 권한

운영 경로마다 필요한 역할을 명세의 `x-stage-roles`에 적었다. 그 가운데 하나만 있으면 된다.

| 값 | 뜻 |
| --- | --- |
| `ACCOUNT` | 로그인한 계정 |
| `CLUB_MEMBER` | 그 동아리의 구성원. 동아리 역할은 묻지 않는다 |
| `PRESIDENT` | 그 동아리의 대표 |
| `OFFICER` | 그 동아리의 임원진. 대표를 포함한다. 공연 경로에서는 그 공연을 연 동아리의 임원진이다 |
| `SHOW_PARTICIPANT` | 그 공연의 공연 참여자. 공연 역할이 하나라도 있는 계정 |
| `LEAD`, `STAFF`, `ARTIST` | 그 공연에서 그 공연 역할을 가진 계정. `STAFF`는 그 공연을 연 동아리의 임원진과 스태프로 더한 부원이다(D48). `ARTIST`는 저장하지 않고, 연결된 아티스트 프로필이 그 공연의 라인업에 있는 계정이다(정할 것 18, [ADR 0011](../adr/0011-artist-role-from-lineup.md)) |
| `STAGE_ADMIN` | STAGE 관리자. 관리자 API에만 쓴다 |

- 서버는 요청마다 DB에서 그 동아리와 공연의 역할을 확인한다. 세션에는 역할을 담지 않는다. 그래서 역할을 해제하거나 구성원을 제외하면 다음 요청부터 막힌다.
- 임원진의 권한은 그 동아리의 모든 공연에 미치고, 공연 역할의 권한은 그 공연에만 미친다. 다른 동아리의 임원진은 이 공연의 임원진이 아니다.
- 검표, 현장 발급, 수동 입장, 입장 현황, 예매 명단 보기는 공연 대표와 스태프가 한다. 임원진은 그 동아리 모든 공연의 스태프이므로 따로 역할을 받지 않는다(D48, R55, [ADR 0013](../adr/0013-officers-are-staff.md)). 권한 확인은 요청마다 읽은 동아리 역할로 계산하고, 임원진에게는 스태프 행을 저장하지 않는다.
- 아티스트 역할만 있는 계정은 그 공연의 정보(`GET /studio/shows/{showId}`)와 미리보기를 본다. 출연자 홈과 출연자 링크를 보는 경로는 UC-20에서 더한다(D12).
- 관리자 API는 요청마다 `stage_admins`에 그 계정이 있는지 확인한다. STAGE 관리자는 동아리 역할이나 공연 역할을 갖지 않으므로 그 동아리의 운영 API는 쓰지 못하고, 동아리 역할로는 관리자 API가 열리지 않는다(D14). STAGE 관리자가 아니면 대상이 있는지 보기 전에 403이다.
- 세션 토큰이 없거나 만료되면 401 `UNAUTHENTICATED`, 역할이 없으면 403 `FORBIDDEN`, 공연이 없으면 404 `NOT_FOUND`다. 관객 API는 작성 중인 공연도 404로 답해 있는지조차 알리지 않는다.

## 오류 응답

오류는 `application/problem+json`으로 보낸다. [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) 형식에 `code`를 더했고 `type`은 쓰지 않는다.

~~~json
{
  "code": "ALLOCATION_BELOW_USAGE",
  "title": "발급했거나 확보한 수보다 적게 줄일 수 없습니다.",
  "status": 409,
  "ticketType": "GENERAL",
  "minimum": 3
}
~~~

- 화면은 `code`로만 분기한다. `title`은 코드마다 정한 짧은 문장이고, `detail`은 상황을 더 설명할 때만 담는다.
- 응답에는 비밀값(QR 토큰, 초대 링크 토큰, 인증 코드와 토큰, 세션 토큰), SQL 오류 원문, 관객 이메일을 넣지 않는다.
- 관객 API는 `Problem`을, 운영 API는 운영 필드를 더한 `StudioProblem`을 쓴다. 운영 필드는 관객 응답에 섞이지 않는다.

### 오류 코드

공통

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `VALIDATION_FAILED` | 400 | 요청 형식이 맞지 않는다. 요청 키가 없는 예매도 여기에 든다 | `errors` |
| `UNAUTHENTICATED` | 401 | 세션 토큰이나 인증 토큰이 없거나 만료됐다 | — |
| `INVALID_CREDENTIALS` | 401 | 로그인 이메일과 비밀번호가 맞지 않는다 | — |
| `FORBIDDEN` | 403 | 그 동아리나 공연에서 필요한 역할이 없다 | — |
| `NOT_FOUND` | 404 | 경로의 대상이 없거나 관객에게 보이지 않는다 | — |
| `REFERENCE_NOT_FOUND` | 422 | 본문이 가리키는 대상이 없다. 동아리에 없는 아티스트, 공연에 없는 무대, 출연자가 아닌 아티스트 | `field` |
| `ALREADY_EXISTS` | 409 | 주소(R6, R8, R43), 구성원, 아티스트 프로필에 연결한 계정(R41)이 이미 있다 | `field` |
| `RATE_LIMITED` | 429 | 요청이 너무 잦다 | `Retry-After` 헤더 |
| `INTERNAL_ERROR` | 500 | 서버 오류 | — |
| `SERVICE_UNAVAILABLE` | 503 | DB나 이미지 저장소에 연결할 수 없다. 이미지 저장소를 설정하지 않은 서버에 이미지를 올려도 여기에 든다 | — |

계정과 동아리

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `EMAIL_ALREADY_REGISTERED` | 409 | 계정이 있는 이메일로 계정을 만들려 한다(R1) | — |
| `VERIFICATION_CODE_MISMATCH` | 422 | 인증 코드가 틀렸다 | `remainingAttempts` |
| `VERIFICATION_EXPIRED` | 410 | 인증 코드가 만료됐거나 시도 횟수를 넘었거나 이미 확인했다(R5, R56). 새 코드를 요청한다. 휴대전화 토큰이 쓸 수 없으면 `field`가 `phoneVerificationToken`이다 | `field` |
| `PHONE_ALREADY_REGISTERED` | 409 | 다른 계정이 가진 휴대전화 번호로 인증하거나 저장하려 한다(R64) | — |
| `SMS_UNAVAILABLE` | 503 | 인증 문자를 보낼 수 없다. 발송 설정이 없거나 하루 발송 한도에 이르렀거나 문자 서비스가 접수하지 않았다([ADR 0018](../adr/0018-phone-verification.md)) | — |
| `ACCOUNT_NOT_FOUND` | 422 | 계정이 없는 이메일을 구성원으로 추가하려 한다(UC-02) | — |
| `NOT_CLUB_MEMBER` | 422 | 그 동아리 구성원이 아닌 계정에 공연 역할을 주거나 아티스트 프로필을 연결하려 한다(R4, R41) | — |
| `TARGET_IS_PRESIDENT` | 409 | 대표를 해제하거나 방출하려 한다. 대표는 넘기기로만 바뀐다(R2) | — |
| `TARGET_IS_OFFICER` | 409 | 임원진을 방출하려 한다. 대표가 먼저 부원으로 해제한다(R39) | — |
| `TARGET_NOT_OFFICER` | 409 | 임원진이 아닌 구성원에게 대표를 넘기려 한다(R38) | — |
| `TARGET_IS_LEAD` | 409 | 공연 대표인 구성원을 방출하려 한다. 대표가 먼저 공연 대표를 다른 구성원으로 바꾼다(R3) | `showIds` |
| `PRESIDENT_CANNOT_LEAVE` | 409 | 대표가 동아리를 나가려 한다. 먼저 대표를 넘긴다(R2) | — |
| `LEAD_CANNOT_LEAVE` | 409 | 공연 대표인 구성원이 동아리를 나가려 한다. 대표가 먼저 공연 대표를 바꾼다(R3) | `showIds` |
| `OFFICER_IS_STAFF` | 409 | 임원진의 스태프 역할을 빼려 한다. 임원진은 모든 공연의 스태프다(D48, R55) | — |
| `ARTIST_IN_USE` | 409 | 라인업, 초대 한도, 초대 링크, 유입이 남은 아티스트를 지우려 한다(R7) | — |
| `ARTIST_LINKED` | 403 | 다른 계정에 연결한 아티스트 프로필의 소개, 인스타그램 아이디, 공개 동의를 임원진이 바꾸려 한다. 연결된 계정만 바꾼다(R45) | — |
| `NOT_SCHOOL_EMAIL` | 422 | 학교 목록에 없는 메일 도메인으로 학교 메일 인증을 요청한다(UC-30, R61) | — |
| `SCHOOL_EMAIL_MISMATCH` | 422 | 동아리 등록 신청의 학교 메일이 고른 캠퍼스의 메일 도메인과 맞지 않는다(R61) | — |
| `DEPARTMENT_IN_USE` | 409 | 계정이 학교 소속으로 고른 학과를 STAGE 관리자가 빼려 한다(R63) | — |
| `APPLICATION_PENDING` | 409 | 대기 중인 동아리 등록 신청이 있는 계정이 또 신청한다(R42) | — |
| `APPLICATION_DECIDED` | 409 | 이미 승인했거나 반려한 신청을 결정하려 한다(R44) | — |
| `APPLICATION_NOT_REJECTED` | 409 | 승인된 신청을 고쳐 다시 신청하려 한다. 반려된 신청만 다시 낸다(R54) | — |
| `JOIN_LINK_DISABLED` | 410 | 임원진이 끄거나 새 링크로 바꾼 가입 링크로 확인하거나 들어오려 한다(R40) | — |

공연

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `INVALID_SHOW_STATUS` | 409 | 지금 공연 상태에서 할 수 없다. 공개 전의 검표, 공연 종료 뒤의 편집·포스터·공연 대표 사진·예매·취소, 다시 공개(R9, R33). 공연 종료는 공연 진행 상태로 판단한다(R49). 일정 때문에 거부하면 `showPhase`가 함께 온다 | `showStatus`, `showPhase` |
| `PUBLISH_REQUIREMENTS_MISSING` | 422 | 공개 조건(R58)을 채우지 않고 공개하려 하거나, 공개한 공연에서 공개 조건의 값을 비운다([공개 조건](#공개-조건과-공개-준비-항목)) | `missingFields` |
| `TICKETING_MODE_LOCKED` | 409 | 공개한 뒤 예매 방식을 바꾸려 한다(R10) | — |
| `TICKETING_DISABLED` | 409 | 티켓 없는 공연에서 티켓 기능을 부른다 | — |
| `PERFORMER_NOT_FOUND` | 404 | 그 공연의 라인업에 없는 아티스트나 아무도 가리키지 않는 주소 이름으로 출연자 페이지를 연다(UC-20) | — |

이미지

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `IMAGE_TOO_LARGE` | 413 | 이미지 본문이 10MB를 넘는다 | — |
| `IMAGE_TYPE_UNSUPPORTED` | 415 | 파일 앞부분이 JPEG, PNG, WebP가 아니다. `Content-Type`이 아니라 파일 내용으로 판단한다 | — |
| `IMAGE_INVALID` | 422 | 이미지를 읽을 수 없거나 4,000만 화소를 넘는다 | — |
| `SHOW_PHOTO_LIMIT_REACHED` | 422 | 공연 대표 사진이 이미 8장인 공연에 사진을 더한다(R60) | — |

예매·티켓

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `INVENTORY_NOT_CONFIGURED` | 409 | 티켓 배정 설정 전에 초대 링크나 현장 발급을 요청한다 | — |
| `CAPACITY_EXCEEDED` | 422 | 배정량 합이 정원을 넘는다(R22) | — |
| `INVITE_QUOTA_OVER_ALLOCATION` | 422 | 초대 한도 합이 출연자 초대 배정량을 넘는다(R24) | — |
| `ALLOCATION_BELOW_USAGE` | 409 | 배정량을 그 유형의 유효 티켓과 확보분보다 작게 줄이려 한다(R23) | `ticketType`, `minimum` |
| `INSUFFICIENT_REMAINING` | 409 | 초대 링크 만들기나 현장 발급에서 그 유형의 잔량이 모자란다(R23) | `ticketType`, `remaining` |
| `INVITE_QUOTA_EXCEEDED` | 409 | 출연자의 초대 한도를 넘는 초대 링크를 만들려 한다(R24) | `artistId`, `remaining` |
| `BOOKING_NOT_OPEN` | 409 | 예매 오픈 전이거나 일반 예매 배정량이 없다(R26) | `bookingOpensAt` |
| `SOLD_OUT` | 409 | 일반 예매 잔량이 0이다(R23) | — |
| `IDEMPOTENCY_KEY_REUSED` | 422 | 같은 요청 키에 다른 인증 이메일을 담았다(R31) | — |
| `INVITE_LINK_UNAVAILABLE` | 410 | 만료됐거나 사용됐거나 무효가 된 초대 링크다(R27) | `reason` |

검표와 티켓 상태

| 코드 | HTTP | 언제 | 함께 담는 필드 |
| --- | --- | --- | --- |
| `ALREADY_CHECKED_IN` | 409 | 입장 완료된 티켓을 검표하거나 취소하려 한다(D3, R29) | `ticketType`, `checkedInAt` |
| `TICKET_CANCELED` | 409 | 취소된 티켓을 검표하거나 다시 취소하려 한다(R29) | `ticketType` |
| `TICKET_WRONG_SHOW` | 409 | 다른 공연의 티켓을 검표한다(R33) | — |
| `TICKET_NOT_FOUND` | 404 | 알 수 없는 QR 토큰이거나, 그 인증 이메일의 티켓이 없다 | — |

관객이 다시 취소하면 `TICKET_CANCELED`, 입장한 뒤 취소하면 `ALREADY_CHECKED_IN`을 받는다. 관객 응답에는 `ticketType`, `checkedInAt`을 담지 않는다.

## 요청 키

일반 예매(`POST /public/shows/{showId}/bookings`)와 현장 발급(`POST /studio/shows/{showId}/walk-ins`)은 `Idempotency-Key` 헤더가 있어야 한다.

- 값은 16–64자의 영문, 숫자, `-`, `_`다. 화면은 예매나 발급 버튼을 누를 때 UUID v4를 하나 만들고, 응답을 받지 못해 다시 보낼 때 같은 값을 쓴다.
- 키는 공연마다 따로다. 공연이 끝날 때까지 지우지 않는다([ERD](erd.md#정한-것)).
- 같은 키로 다시 보내면 처음 돌려준 티켓을 200으로 돌려준다. 그 사이 티켓이 취소됐으면 취소된 티켓을 돌려주고 새로 발급하지 않는다(R31).
- 같은 키에 다른 인증 이메일을 담으면 `IDEMPOTENCY_KEY_REUSED`로 거부한다. 현장 발급에는 이메일이 없어 키만 본다.
- 매진처럼 발급하지 못한 요청은 키가 남지 않는다. 같은 키로 다시 보내면 처음부터 다시 판단한다.
- 같은 키의 요청이 동시에 오면 나중 요청은 앞 요청이 끝나기를 기다렸다가 그 티켓을 받는다.
- 초대 링크 사용은 링크가 한 번만 쓰이므로(R27) 요청 키가 없다. 같은 인증 이메일로 다시 보내면 그 링크로 받은 티켓을 돌려준다.

## 공연 일정과 상태

공연에는 두 가지 상태가 있다. 저장하는 공연 상태 `status`와, 저장하지 않고 공연 일정으로 계산하는 공연 진행 상태 `phase`다(R49, [ADR 0010](../adr/0010-scope-without-live-progress.md)). `endsAt`, `phase`와 일정 검증은 #152에서 구현했다. 공연 종료 명령으로 저장하던 `ENDED`와 `ended_at`은 #153에서 지웠다. 마이그레이션 0019가 저장된 `ENDED`를 `PUBLISHED`로 바꾸고, 종료 예정 시각보다 일찍 끝낸 공연은 그 시각을 종료 예정 시각으로 옮겼다.

| 값 | 뜻 | 바뀌는 때 |
| --- | --- | --- |
| `status` = `DRAFT` | 작성 중. 관객 API는 404로 답한다 | 공연을 만들 때 |
| `status` = `PUBLISHED` | 공개됨 | 공개할 때(R9). 되돌리지 않는다 |
| `phase` = `SCHEDULED` | 공연 예정 | 지금 시각 < `startsAt` |
| `phase` = `IN_PROGRESS` | 공연 진행 중 | `startsAt` ≤ 지금 시각 < `endsAt` |
| `phase` = `ENDED` | 공연 종료 | `endsAt` ≤ 지금 시각 |

- 시각은 UTC 시각끼리 비교한다. 화면은 한국 시간(`Asia/Seoul`)으로 보여 준다. 구간은 반열린 구간 `[startsAt, endsAt)`이라 시작 정각은 진행 중이고 종료 정각은 종료다. 예를 들어 19:00–21:00 공연은 18:59:59에 공연 예정, 19:00:00에 공연 진행 중, 20:59:59에 공연 진행 중, 21:00:00에 공연 종료다.
- 작성 중인 공연의 `phase`는 `null`이다. 공개한 공연은 `startsAt`과 `endsAt`이 늘 있다.
- 공개할 때 `endsAt`이 꼭 있어야 하고 공개한 뒤에는 비우지 못한다(정할 것 15, R58). 그래서 공개한 공연은 모두 종료 예정 시각에 공연 종료가 된다. 마이그레이션 0016이 `endsAt` 없이 공개된 공연에 시작 두 시간 뒤를 채웠다.
- 공연 만들기와 수정은 `endsAt`이 `startsAt`보다 늦어야 한다. 같거나 이르면 400 `VALIDATION_FAILED`이고 `errors`에 `endsAt`을 담는다. 시작만 바꿔도 저장된 종료와 함께 같은 규칙으로 검사한다. DB의 CHECK가 한 번 더 막는다(R48).
- `phase`는 API가 응답할 때 API 서버의 시각으로 계산해 담는다. DB 시각은 쓰지 않는다. 서버가 판단하는 일(종료 뒤 편집과 포스터 잠금, 내 공연 순서, 예매 마감)도 같은 함수를 쓴다.
- 공개한 공연은 `phase`가 `ENDED`가 되면(종료 예정 시각 정각부터) 공연 정보, 일정, 포스터, 공연 대표 사진을 고치지 않는다(정할 것 16, D20). 409 `INVALID_SHOW_STATUS`이고 `showStatus`는 `PUBLISHED`, `showPhase`는 `ENDED`다. 늦게 끝날 것 같으면 종료 전에 종료 예정 시각을 늦춘다. 종료 예정 시각을 지금보다 이르게 저장하면 그때부터 공연 종료이므로 STUDIO는 저장 전에 한 번 더 묻는다. 작성 중인 공연은 지난 일정이어도 고친다.
- 수정은 공연 행을 잠근 뒤 조건부 UPDATE 하나로 한다. 종료 예정 시각이 요청 시각보다 늦은지와, 한쪽만 보낸 일정이 저장된 다른 쪽과 맞는지를 `WHERE`에 넣는다. 거부 이유는 잠근 그 행으로 정한다. 일정은 거부된 직후 다른 요청이 고쳐 다시 맞을 수 있기 때문이다. 그래서 시작과 종료를 동시에 고쳐도 둘이 엇갈리지 않고, 나중 요청은 400 `VALIDATION_FAILED`를 받는다.
- 공연 종료 뒤에도 검표와 수동 입장을 받는다(정할 것 17). 입장 기록은 그대로 남는다. 검표 경로를 만들 때(#41, #43) 적용한다.
- 관객 웹은 서버에서 페이지를 그린 시각을 함께 내려 보낸다. 화면은 기기 시계와의 차이를 보정해 두고, 다음 경계 시각(`startsAt`이나 `endsAt`)이 되면 서버를 다시 부르지 않고 표시를 바꾼다. 폴링, SSE, 운영진의 시작·종료 버튼은 없다.
- 일정을 바꾸면 다음 응답부터 새 `phase`가 나온다. 이미 열린 페이지는 새로 불러올 때 바뀐다.
- 예매를 받는지는 `BookingStatus`가 따로 알린다. 예매 정책은 공연 진행 상태와 별개다.
- 화면의 통과 조건(시작 1초 전, 시작 정각, 종료 1초 전, 종료 정각, 일정을 바꾼 뒤)은 [UC-40](../domain/use-cases.md#uc-40-공연-일정과-공연-진행-상태)에 있다.

## 공개 조건과 공개 준비 항목

공개 조건은 R58이다(D41, 정할 것 15). 빠진 값은 422 `PUBLISH_REQUIREMENTS_MISSING`의 `missingFields`에 아래 표의 순서로 모두 담는다. 공연 값이 먼저이고 예매 준비가 뒤다.

| 공개 준비 항목 | `key` | 값(`missingFields`의 이름) | 비고 |
| --- | --- | --- | --- |
| 공연 기본 정보 | `BASIC` | 공연 이름과 공연 주소 | 공연을 만들 때 받으므로 늘 채워져 있다 |
| 장소·일시 | `SCHEDULE` | `startsAt`, `endsAt`, `venueName` | 시작이 종료보다 이르다(R48) |
| 공연 소개 | `DESCRIPTION` | `description` | |
| 안내·유의사항 | `GUIDE` | `venueGuide`, `notice` | |
| 예매 준비 | `BOOKING` | `capacity`, `bookingOpensAt` | 무료 티켓 공연만 본다. 정원은 1 이상이어야 한다. 티켓 없는 공연은 늘 완료다 |

- 포스터, 공연 대표 사진, 공연 위치(`venueLocation`), 공연 참여자는 공개 조건이 아니다.
- 비어 있거나 공백뿐인 글은 저장할 때 `null`이 되므로 값이 없는 것으로 본다.
- 운영 공연 응답(`StudioShow`)의 `readiness`가 같은 계산을 담는다. `items`는 위 표의 순서로 항목마다 `done`과 그 항목의 `missingFields`를 담는다. `remaining`은 끝나지 않은 항목 수, `next`는 처음으로 끝나지 않은 항목의 `key`다. 모두 끝났으면 `remaining`은 0, `next`는 `null`이다. 공개한 공연은 모두 끝난 상태다.
- 재고 조회 권한(`OFFICER`)이 없는 공연 대표도 `readiness`로 예매 준비가 끝났는지와 빠진 값의 이름을 본다. 정원과 예매 오픈 시각의 값은 주지 않는다.
- 공개는 공연 행을 `FOR NO KEY UPDATE`로 잠근 뒤 권한, 상태(작성 중이 아니면 409 `INVALID_SHOW_STATUS`), 공개 조건 순서로 검사한다. 예매 준비는 `booking`이 구현한 읽기 전용 포트로 읽는다([ADR 0015](../adr/0015-publish-readiness-port.md)).
- 공개한 공연은 공개 조건의 값을 비우지 못한다. `PATCH /studio/shows/{showId}`로 비우면 422이고 `missingFields`에 비운 값이 온다. 티켓 배정 설정(`PUT /studio/shows/{showId}/inventory`)은 공연 행을 `FOR SHARE`로 잠근 뒤 공개 여부를 읽는다. 공개한 공연의 정원을 0으로 하거나 예매 오픈 시각을 비우면 422다. 작성 중인 공연은 둘 다 비워 저장할 수 있다.
- 공개와 티켓 배정 설정이 동시에 오면 나중 요청이 앞 요청의 커밋을 기다린 뒤 그 결과를 보고 판단한다. 그래서 공개한 공연이 예매 준비 없이 남지 않는다.
- DB의 CHECK `shows_status_publish_requirements_check`는 공연 값만 한 번 더 막는다. 예매 준비는 다른 테이블이라 위의 잠금과 서비스 코드가 지킨다.
- 마이그레이션 0016은 공개 조건을 채우지 않은 채 공개된 공연에 안내 문구와 종료 예정 시각을 채웠다([ERD](erd.md#공연)). 예매 준비는 채우지 않았다. 그런 공연은 티켓 배정 설정을 저장할 때 정원과 예매 오픈 시각을 함께 보내야 한다.
- 공개한 뒤에만 쓰는 운영 경로(예매 명단, 검표, 입장 현황, 입장 관리)가 작성 중인 공연을 거절하는 검사는 각 경로를 만드는 이슈에서 넣는다(D42). 티켓 배정 설정은 작성 중에도 쓴다.

## 관객 응답

> **2026-12-29 변경 예정(D16, D17):** 관객은 LIVE와 STUDIO가 함께 쓰는 STAGE 계정으로 로그인해 예매하고, 유효 티켓은 공연마다 계정당 한 장이다. 아래의 인증 이메일 기준 설명은 #33(LIVE 회원 가입과 로그인)과 #35(회원 일반 예매)에서 계약, 스키마, 코드와 함께 계정 기준으로 바꾼다. 결정은 [유스케이스](../domain/use-cases.md#정한-운영-방식), 바뀌는 범위는 [시안 정합화](../planning/design-alignment.md#9-api와-데이터-변경)에 있다.

관객 API의 응답 스키마는 보여 줄 필드만 골라 따로 정의했다([관객 응답에서 빼는 필드](contexts.md#관객-응답에서-빼는-필드)). 운영 스키마를 참조하지 않는다.

| 스키마 | 쓰는 곳 | 빼는 것 |
| --- | --- | --- |
| `ShowPage`, `ShowSummary` | 공연 페이지, 출연자 페이지, 초대 링크 확인 | 정원, 배정량, 확보분, 잔량, 초대 한도, 공연 스태프. 예매는 `BookingStatus`로만 알린다 |
| `PublicArtist`, `PublicArtistRef` | 출연자 | 사진·소개 공개가 없는 사진과 소개(null), 인스타그램 공개가 없는 인스타그램 아이디(null), 동의 여부, 연결된 계정 |
| `AttendeeTicket` | 예매, 초대 링크 사용, 다시 열기, 취소 | 인증 이메일. QR 토큰은 발급 상태일 때만 담는다 |
| `Problem` | 관객 API의 오류 | 운영 오류 필드 |

- 계정 프로필(본명, 휴대전화 번호, 생년월일, 학교 소속)은 어느 관객 응답에도 넣지 않는다(R51). 출연자는 아티스트 프로필의 공개 동의한 값만 보인다. 이름, 주소 이름, 한 줄 소개(`tagline`)는 동의 없이 보인다.
- 공연 페이지의 `performers`와 출연자 페이지는 공연 아티스트(라인업)로 정한다(D27, R50). `performers`는 라인업 전체를 이름 가나다 순으로 한 번에 담고(R52), 연결된 계정은 담지 않는다. 한 출연자는 많아야 약 4KB(소개 1,000자와 서명한 사진 주소)이고 라인업 크기에는 상한이 없어 응답 크기도 라인업에 비례한다. 출연자가 수백 명이 되면 나눠 받기를 다시 본다.
- `ShowSummary`의 `clubGenre`는 주최 동아리의 장르다. 공연은 장르를 저장하지 않으므로 공연을 고쳐도 바뀌지 않는다(D34, R57). 운영진은 `Me`의 `clubs[].genre`로 같은 값을 본다.
- 운영진의 공연 페이지 미리보기(`GET /studio/shows/{showId}/preview`)도 `ShowPage`를 그대로 돌려준다. 미리보기에서 보이는 것이 공개한 뒤 관객이 보는 것과 같다.
- `apps/api/test/openapi.test.ts`가 관객 경로의 응답에 빼야 할 필드 이름이 없는지, 운영 스키마를 참조하지 않는지 검사한다. 운영 경로에는 `x-stage-roles`와 세션 토큰 요구가 있는지도 본다.

## 이미지

포스터, 공연 대표 사진, 아티스트 사진, 계정 사진은 같은 방식으로 올린다. 고른 방식과 이유는 [ADR 0009](../adr/0009-image-upload.md)에 있다.

- 이미지 파일 하나를 요청 본문 그대로 `PUT`(공연 대표 사진은 한 장을 더하는 `POST`)으로 보낸다. `Content-Type`은 `image/`로 시작하고 본문은 10MB까지다. 세션 토큰이 없는 요청은 본문을 읽기 전에 401이다.
- 서버는 파일 앞부분으로 JPEG, PNG, WebP인지 확인하고, 사진의 방향을 맞추고 긴 변을 줄여(포스터 2000px, 공연 대표 사진과 사진 1200px) 메타데이터 없이 다시 저장한다. 투명한 부분이 있으면 PNG, 없으면 JPEG다.
- 성공하면 바꾼 대상을 돌려준다. 공연은 `StudioShow`, 아티스트는 `StudioArtist`, 계정은 `Account`다. `DELETE`는 이미지를 지우고 같은 응답을 돌려준다. 지울 이미지가 없어도 200이다.
- 권한 확인 → 이미지 처리와 업로드 → 대상 행을 잠그고 키 바꾸기 → 커밋 뒤 이전 객체 지우기 순서다. 같은 대상의 이미지를 동시에 바꾸면 마지막에 커밋한 이미지가 남는다(R46).
- 응답의 `posterUrl`, `photoUrl`은 비공개 버킷의 서명된 GET 주소다. 정시를 기준으로 한 시간 동안 같은 주소가 나오고 두 시간 뒤 만료된다. 웹은 이 주소가 담긴 응답을 한 시간보다 오래 캐시하지 않는다. 이미지 저장소를 설정하지 않은 서버에서는 주소가 `null`이다.
- 공연 대표 사진은 공연마다 8장까지다(R60, D35). `POST /studio/shows/{showId}/photos`가 한 장을 더하고 201과 `StudioShow`를 돌려준다. 이미 8장이면 422 `SHOW_PHOTO_LIMIT_REACHED`다. 이미지를 읽기 전에 한 번, 공연 행을 잠근 뒤 한 번 더 센다. `DELETE /studio/shows/{showId}/photos/{photoId}`는 그 사진을 지우고 `StudioShow`를 돌려준다. 그 공연에 없는 사진이면 바꾸지 않고 200이다. 공연 종료가 된 공연은 사진을 더하거나 지우지 않는다(409 `INVALID_SHOW_STATUS`).
- 운영 응답 `StudioShow.photos`는 사진 ID와 서명된 주소를, 관객 응답 `ShowPage.photoUrls`는 서명된 주소만 올린 순서대로 담는다. 사진이 없으면 빈 배열이다. 이미지 저장소를 설정하지 않은 서버에서는 운영 응답의 주소가 `null`이고 관객 응답에는 사진이 빠진다. 포스터가 없어도 사진을 포스터 자리에 쓰지 않는다. 공연 대표 사진은 공개 조건이 아니다.
- 아티스트 사진과 소개는 관객 응답에 사진·소개 공개(`profilePublicConsent`)가 있을 때만 담고, 인스타그램 아이디는 인스타그램 공개(`instagramPublicConsent`)가 있을 때만 담는다(정할 것 12). 동의를 거두면 다음 응답부터 빠지고, 이미 받은 사진 주소는 만료될 때까지 열린다.
- 포스터를 올리면 서버가 포스터 색 `posterColor`를 고른다. 포인트 컬러가 비었거나 이전 포스터 색과 같으면 포인트 컬러를 자동으로 둔 것으로 보고 `accentColor`도 새 포스터 색으로 바꾼다. 무채색 포스터면 둘 다 비운다. 직접 고른 색은 그대로 둔다(R47). 포스터를 지우면 포스터 색을 비우고, 포인트 컬러가 자동이었으면 그것도 비운다. 공연 종료가 된 공연(`phase` = `ENDED`)의 포스터는 바꾸지 않는다.

## 경로 목록

모든 운영 경로와 관리자 경로는 세션 토큰이 필요하다. 계정 만들기와 로그인, 계정 인증만 예외다.

### 경로의 구현 상태

명세에는 지금 구현한 경로와 앞으로 만들 경로가 함께 있다. 경로마다 명세의 `x-stage-status`에 적고 아래 표의 상태 열에도 같은 값을 적는다. `apps/api/test/openapi.test.ts`가 둘이 같은지와, 구현됨인 경로를 서버가 실제로 받는지 검사한다.

| 상태 | `x-stage-status` | 뜻 |
| --- | --- | --- |
| 구현됨 | `implemented` | 서버가 받고 테스트가 있다 |
| 정리 대상 | `retiring` | 범위에서 뺀 기능의 경로다. `deprecated: true`도 붙인다. 지금은 없다. 입구 경로는 #188에서, 큐시트·실시간 진행·공연 종료·관객 인증 경로는 #153에서 지웠다(ADR 0010, ADR 0012, D16) |
| 계획 | `planned` | 기능 이슈에서 만들 경로다. 요청과 응답은 구현할 때 바뀔 수 있다 |

명세에 아직 없는 계획 계약은 [계획한 계약](#계획한-계약)에 적었다.

### 계정과 권한 `auth`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `POST /studio/email-verifications` | 계정 인증 코드 보내기 | — | UC-01 | 구현됨 |
| `POST /studio/email-verifications/{verificationId}/confirm` | 계정 인증 코드 확인 | — | UC-01 | 구현됨 |
| `POST /studio/phone-verifications` | 가입 중 휴대전화 인증 코드 보내기(이메일 인증 토큰) | — | UC-01 | 구현됨 |
| `POST /studio/phone-verifications/{verificationId}/confirm` | 휴대전화 인증 코드 확인 | — | UC-01, UC-31 | 구현됨 |
| `POST /studio/accounts` | 계정 만들기와 프로필 설정 | — | UC-01 | 구현됨 |
| `POST /studio/sessions` | 로그인 | — | UC-01 | 구현됨 |
| `DELETE /studio/sessions/current` | 로그아웃 | `ACCOUNT` | UC-01 | 구현됨 |
| `GET /studio/me/profile` | 내 계정 프로필 | `ACCOUNT` | UC-31 | 구현됨 |
| `PATCH /studio/me/profile` | 계정 프로필 고치기, 보완 | `ACCOUNT` | UC-01, UC-31 | 구현됨 |
| `POST /studio/me/phone-verifications` | 로그인한 계정의 휴대전화 인증 코드 보내기 | `ACCOUNT` | UC-01, UC-31 | 구현됨 |
| `PUT /studio/me/photo` | 계정 사진 올리기([이미지](#이미지)) | `ACCOUNT` | UC-31 | 구현됨 |
| `DELETE /studio/me/photo` | 계정 사진 지우기 | `ACCOUNT` | UC-31 | 구현됨 |
| `GET /studio/me` | 내 계정, STAGE 관리자 여부, 동아리, 역할이 있는 공연과 임원진인 동아리의 공연. `show` 모듈이 받는다([유스케이스 배정](contexts.md#유스케이스-배정)) | `ACCOUNT` | UC-01 | 구현됨 |
| `POST /studio/school-verifications` | 학교 메일 인증 코드 보내기 | `ACCOUNT` | UC-30 | 구현됨 |
| `POST /studio/school-verifications/{verificationId}/confirm` | 학교 메일 인증 코드 확인 | `ACCOUNT` | UC-30 | 구현됨 |
| `GET /studio/shows/{showId}/participants` | 공연 참여자 목록 | `OFFICER` | UC-05 | 구현됨 |
| `PUT /studio/shows/{showId}/lead` | 공연 대표 바꾸기 | `PRESIDENT` | UC-05 | 구현됨 |
| `PUT /studio/shows/{showId}/participants/{accountId}/roles/{role}` | 스태프 역할 주기 | `OFFICER` | UC-05 | 구현됨 |
| `DELETE /studio/shows/{showId}/participants/{accountId}/roles/{role}` | 스태프 역할 해제 | `OFFICER` | UC-05 | 구현됨 |

- 계정 만들기는 본명, 비밀번호, 생년월일을 꼭 받고 휴대전화 토큰과 학교 소속은 선택이다. 생년월일은 1900-01-01부터 오늘(한국 시각)까지이고 만 14세 미만이면 400 `VALIDATION_FAILED`(`birthDate`)다. 휴대전화 토큰이 없으면 번호 없이 만들고 보완 필요로 둔다. 화면은 문자를 보낼 수 없을 때만 빼고 보낸다([ADR 0018](../adr/0018-phone-verification.md)).
- 휴대전화 토큰은 계정 만들기나 프로필 저장의 트랜잭션에서 만료시켜 한 번만 쓴다(R56). 만료됐거나, 이미 썼거나, 다른 이메일로 받은 토큰은 410 `VERIFICATION_EXPIRED`(`phoneVerificationToken`)다. 그 사이 다른 계정이 번호를 저장했으면 409 `PHONE_ALREADY_REGISTERED`다(R64).
- 학교 소속은 `campusId`, `department`, `admissionYear`를 함께 보낸다(R51). 학과는 그 캠퍼스의 학과 목록에 있는 이름이어야 하고, 없는 캠퍼스나 학과는 422 `REFERENCE_NOT_FOUND`(`school.campusId`, `school.department`)다. 학번은 1900부터 올해(한국 시각) 다음 해까지다. 프로필 고치기에서 `school: null`은 학교 소속을 지운다.
- 프로필 고치기는 보낸 항목만 바꾼다. 휴대전화 번호와 생년월일은 지울 수 없고, 번호는 새 휴대전화 토큰으로만 바꾼다(D49). 사진은 `PUT`·`DELETE /studio/me/photo`로 바꾼다.
- 계정 프로필의 `needsProfileSetup`은 휴대전화 번호나 생년월일이 없으면 참이다. `GET /studio/me`에도 같은 값이 있다. STUDIO는 로그인한 뒤 참이면 프로필 설정으로 보낸다. 예매와 초대 링크 사용의 확인은 #35에서 더한다.
- 휴대전화 번호와 생년월일은 `GET`·`PATCH /studio/me/profile`의 본인 응답에만 있다(R51). 학교 소속의 `schoolName`, `campusName`, `name`은 캠퍼스 찾기와 같은 값이다.
- `GET /studio/me`의 동아리는 이름 순이다. 임원진인 동아리의 공연은 모두 담고 `roles`에 `STAFF`가 있다(D48, R55). 공연은 끝나지 않은 공연을 일시가 가까운 순으로 먼저, 일시를 정하지 않은 공연을 그다음에, 끝난 공연을 최근 순으로 담는다. 한 공연의 공연 역할은 `LEAD`, `STAFF`, `ARTIST` 순이다. 연결된 아티스트 프로필이 그 공연의 라인업에 있으면 `ARTIST`가 붙는다(정할 것 18).
- 공연 참여자 경로는 `auth`가 받는다. 공연 대표 행의 동아리로 공연을 연 동아리를 찾으므로 `show`를 부르지 않는다. 공연 대표 행이 없는 공연 ID는 404다(R3).
- 공연 참여자 목록은 공연 대표를 먼저, 그다음 본명 순으로 담는다. 저장하는 공연 역할은 `LEAD`와 `STAFF`이고 경로의 `role`은 `STAFF`만 받는다. `ARTIST`를 보내면 400 `VALIDATION_FAILED`다. 아티스트 역할은 공연 아티스트 배정에서 계산한다(정할 것 18). 전에 저장된 `ARTIST` 행은 마이그레이션 0019가 연결된 프로필을 라인업에 넣은 뒤 지웠다. 공연 대표는 해제하지 않고 `PUT …/lead`로만 바꾼다(R3). 이전 공연 대표는 공연 대표 역할만 잃는다.
- 공연 대표 바꾸기, 역할 주기와 해제는 공연을 연 동아리의 구성원 변경 잠금을 먼저 얻은 뒤 요청한 계정의 역할과 대상이 구성원인지 읽는다([동아리 역할과 공연 역할 변경](../domain/aggregates.md#동아리-역할과-공연-역할-변경)). 구성원이 아니면 `NOT_CLUB_MEMBER`다(R4).
- 임원진은 저장된 행이 없어도 공연 참여자 목록에 `STAFF`로 나온다. 각 참여자의 `clubRole`이 `PRESIDENT`나 `OFFICER`면 자동 스태프이고, `MEMBER`의 `STAFF`는 임원진이 더한 것이다(D48, R55, S116). 임원진에게 `STAFF`를 주면 저장하지 않고 204, 빼면 409 `OFFICER_IS_STAFF`다. 대상의 동아리 역할도 같은 잠금 아래에서 읽으므로 임원진 지정·해제와 겹쳐도 둘 중 하나가 먼저 끝난 상태를 본다. 임원진에게 전에 저장된 스태프 행은 그대로 두고, 임원진에서 해제되면 그 공연에서만 스태프로 남는다([ADR 0013](../adr/0013-officers-are-staff.md)).

### 동아리 `club`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `POST /studio/club-applications` | 동아리 등록 신청 | `ACCOUNT` | UC-30 | 구현됨 |
| `GET /studio/club-applications` | 내 동아리 등록 신청 | `ACCOUNT` | UC-30 | 구현됨 |
| `POST /studio/club-applications/{applicationId}/reapply` | 반려된 신청을 고쳐 다시 신청 | `ACCOUNT` | UC-30 | 구현됨 |
| `POST /studio/join-links/lookup` | 가입 링크 확인 | `ACCOUNT` | UC-29 | 구현됨 |
| `POST /studio/join-links/join` | 가입 링크로 가입하기 | `ACCOUNT` | UC-29 | 구현됨 |
| `GET /studio/clubs/{clubId}` | 동아리 정보 | `CLUB_MEMBER` | UC-02 | 구현됨 |
| `GET /studio/clubs/{clubId}/members` | 구성원 목록 | `CLUB_MEMBER` | UC-02 | 구현됨 |
| `POST /studio/clubs/{clubId}/members` | 구성원 추가(부원으로) | `OFFICER` | UC-02 | 구현됨 |
| `PATCH /studio/clubs/{clubId}/members/{accountId}` | 임원진 지정·해제 | `PRESIDENT` | UC-02 | 구현됨 |
| `DELETE /studio/clubs/{clubId}/members/{accountId}` | 부원 방출 | `OFFICER` | UC-02 | 구현됨 |
| `POST /studio/clubs/{clubId}/members/{accountId}/hand-over` | 대표 넘기기 | `PRESIDENT` | UC-02 | 구현됨 |
| `DELETE /studio/me/clubs/{clubId}` | 동아리 나가기 | `ACCOUNT` | UC-02 | 구현됨 |
| `GET /studio/clubs/{clubId}/join-link` | 켜진 가입 링크 | `OFFICER` | UC-29 | 구현됨 |
| `POST /studio/clubs/{clubId}/join-link` | 가입 링크 만들기. 켜진 링크는 끈다 | `OFFICER` | UC-29 | 구현됨 |
| `DELETE /studio/clubs/{clubId}/join-link` | 가입 링크 끄기 | `OFFICER` | UC-29 | 구현됨 |
| `GET /studio/clubs/{clubId}/artists` | 아티스트 목록 | `CLUB_MEMBER` | UC-03 | 구현됨 |
| `POST /studio/clubs/{clubId}/artists` | 아티스트 등록 | `OFFICER` | UC-03 | 구현됨 |
| `PATCH /studio/clubs/{clubId}/artists/{artistId}` | 아티스트 수정 | `OFFICER` | UC-03 | 구현됨 |
| `DELETE /studio/clubs/{clubId}/artists/{artistId}` | 아티스트 삭제 | `OFFICER` | UC-03 | 구현됨 |
| `PUT /studio/clubs/{clubId}/artists/{artistId}/photo` | 아티스트 사진 올리기([이미지](#이미지)) | `OFFICER` | UC-03 | 구현됨 |
| `DELETE /studio/clubs/{clubId}/artists/{artistId}/photo` | 아티스트 사진 지우기 | `OFFICER` | UC-03 | 구현됨 |
| `GET /studio/me/artists` | 내 계정에 연결된 아티스트 프로필 목록(동아리와 함께) | `ACCOUNT` | UC-31 | 구현됨 |
| `PATCH /studio/me/artists/{artistId}` | 내 계정에 연결된 아티스트 프로필의 소개, 인스타그램 아이디, 공개 동의 고치기 | `ACCOUNT` | UC-31 | 구현됨 |
| `PUT /studio/me/artists/{artistId}/photo` | 내 계정에 연결된 아티스트 프로필의 사진 올리기 | `ACCOUNT` | UC-31 | 구현됨 |
| `DELETE /studio/me/artists/{artistId}/photo` | 내 계정에 연결된 아티스트 프로필의 사진 지우기 | `ACCOUNT` | UC-31 | 구현됨 |

- 동아리는 등록 신청이 승인될 때 만들어진다. 동아리를 바로 만드는 경로는 없다(D13).
- 동아리 나가기는 요청한 계정 자신의 구성원 행을 지운다(D43). 방출과 같은 구성원 변경 잠금을 얻고, 그 동아리 공연의 스태프 역할을 같은 트랜잭션에서 해제하며, 연결된 아티스트 프로필의 연결은 외래 키가 끊는다. 아티스트 역할은 라인업에서 계산하므로 따로 지울 것이 없다(R4, R41, R53). 대표는 409 `PRESIDENT_CANNOT_LEAVE`, 공연 대표인 공연이 있으면 아무것도 바꾸지 않고 409 `LEAD_CANNOT_LEAVE`이며 `showIds`에 그 공연을 담는다. 구성원이 아니거나 없는 동아리는 404다. 나간 뒤에는 그 동아리의 운영 API가 403이고, 기록(출연, 티켓, 프로필)은 남는다.
- 구성원 목록은 요청한 구성원을 먼저, 그다음 대표, 임원진, 부원 순으로 담고 같은 역할 안에서는 본명 가나다 순이다(D43). 이메일은 임원진에게만 담는다(ADR 0007).
- 구성원 응답(목록, 추가, 역할 변경, 대표 넘기기)은 계정 사진의 서명된 주소(`photoUrl`)와 학교 소속(`school`: 캠퍼스, 학과, 학번)을 담는다. 학교를 고르지 않은 계정은 `null`이다. 같은 동아리 구성원만 부르므로 소속도 그들에게만 간다. 휴대전화 번호와 생년월일은 담지 않는다(R51).
- 구성원 목록의 `query`(본명의 일부, 대소문자 무시)와 `role`은 순서를 그대로 두고 좁힌다. `page`(1부터)를 보내면 그 쪽의 열 명을 담는다. 마지막 쪽보다 크면 `items`가 비어 있다. 응답의 `total`은 조건에 맞는 수, `memberCount`는 동아리 전체 수다("부원 N명"). `page`를 빼면 조건에 맞는 모두를 담고 `page`는 `null`이다. 공연 참여자 화면(S116)의 스태프 지정이 이렇게 전체를 받는다.
- 신청은 학교 이름 대신 학교 목록의 캠퍼스(`campusId`)를 받는다(D56). 학교 메일이 그 캠퍼스 학교의 메일 도메인이나 그 아래 도메인이어야 하고, 한 캠퍼스로 좁힌 도메인은 그 캠퍼스에만 맞는다. 맞지 않으면 422 `SCHOOL_EMAIL_MISMATCH`, 없는 캠퍼스는 422 `REFERENCE_NOT_FOUND`(`campusId`)다(R61). 화면은 인증한 메일의 도메인으로 `GET /studio/campuses`를 불러 고를 캠퍼스를 보이고, 하나뿐이면 미리 고른다.
- 신청의 `schoolName`은 신청할 때의 캠퍼스 이름(예 `경희대학교 국제캠퍼스`)이다. 학교 목록 전에 낸 신청은 신청자가 적은 학교 이름이고 `campus`가 `null`이다. 그런 신청을 다시 신청할 때는 `campusId`를 보내야 하고, 빠지면 400 `VALIDATION_FAILED`(`errors`에 `campusId`)다. 승인하면 신청의 캠퍼스를 동아리에 옮긴다.
- 내 신청은 최근 순이다. 학교 메일, 신청 메모, 회장 소개 게시물 주소는 신청자 본인의 응답과 관리자 API에만 담고 동아리 응답에는 넣지 않는다([ADR 0008](../adr/0008-club-registration.md)).
- 홈페이지 주소(`homepageUrl`)와 인스타그램 주소(`instagramUrl`)는 둘 다 필수이고 `https://`로 시작한다(D51). 인스타그램 주소는 `https://instagram.com/계정`(또는 `www.instagram.com`) 형식의 계정 주소만 받는다. 화면이 주소에서 계정 이름을 뽑아 @와 함께 보이기 때문이다. 게시물 주소(`/p/…`)는 받지 않는다.
- 승인하면 두 주소를 동아리에 옮긴다. 운영 동아리 응답(`Club`)에 담고 동아리 홈에 링크로 보인다. 마이그레이션 0014가 공식 SNS 링크 하나를 받던 신청의 주소를 인스타그램 주소(instagram.com이면)나 홈페이지 주소로 옮겼으므로, 그 전의 신청과 동아리는 한쪽이 `null`일 수 있다. 그런 신청을 다시 신청할 때 빠진 주소를 보내지 않으면 400 `VALIDATION_FAILED`다(`errors`에 그 필드).
- 회장 소개 게시물 주소(`presidentPostLink`)는 처음 신청할 때 넣지 않아도 된다. 홈페이지 주소처럼 `https://`로 시작해야 하고, 빈 문자열은 없는 것으로 저장한다.
- 다시 신청은 반려된 내 신청을 바탕으로 새 신청을 대기로 넣는다(R54). 보낸 값만 바뀌고 빠진 값은 반려된 신청의 값을 쓴다. 반려된 신청은 이유와 함께 남고, 새 신청의 `previousApplicationId`가 그것을 가리킨다. 다른 계정의 신청이거나 없는 신청은 404, 대기 중인 신청은 `APPLICATION_PENDING`, 승인된 신청은 `APPLICATION_NOT_REJECTED`다.
- 다시 신청할 때 학교 메일을 바꾸지 않으면 인증 토큰을 보내지 않고 반려된 신청에서 인증한 메일을 쓴다. 바꾸면 새 메일로 인증한 토큰을 보낸다(UC-30). 만료되거나 이미 쓴 토큰은 `VERIFICATION_EXPIRED`이고 아무것도 넣지 않는다.
- 다시 신청한 신청도 처음 신청과 같이 R42와 R43을 지킨다. 같은 반려된 신청으로 두 번을 동시에 보내면 하나만 대기로 남고 다른 하나는 `APPLICATION_PENDING`이다.
- 켜진 가입 링크는 동아리마다 하나라 `/poster`처럼 단수 경로다(R40). 토큰은 만들 때 응답에만 담고 서버에는 SHA-256 해시만 남긴다. 그래서 켜진 링크 보기에는 토큰이 없고, 잃어버리면 새로 만든다([ERD](erd.md#표기-규칙)).
- 가입은 새로 부원이 되면 201, 이미 구성원이면 역할을 바꾸지 않고 200이다. 없는 토큰은 404, 꺼진 링크는 410 `JOIN_LINK_DISABLED`다.
- 아티스트 목록은 이름 순이고 구성원이면 누구나 본다. 프로필에 연결한 계정은 본명과 함께 `account`에 담고, 외부 아티스트의 프로필은 `null`이다(D12, D15).
- 아티스트 목록은 나누지 않고 동아리의 아티스트를 모두 준다. 공연 참여자 화면(S116)의 아티스트 찾기는 이 응답 하나로 전체 수, 활동명·팀명과 본명 검색, 라인업에 있음·계정 연결·외부 아티스트 필터, 열 개씩 더 보기를 한다(D52). 아티스트 관리 화면(S102)은 없앴다. 한 동아리의 아티스트는 수십 개라 한 번에 받아도 되고, 수백 개가 되면 쪽 나누기를 다시 본다. 연결된 계정의 학교, 학과, 학번은 `account.school`에 담고, 학교를 고르지 않은 계정과 외부 아티스트(`account`가 `null`)에는 없다. 공연 라인업의 `account`도 같다(R51).
- 아티스트에 계정을 연결할 때는 그 구성원 행을 `FOR KEY SHARE`로 잠근 뒤 구성원인지 본다. 구성원이 아니면 `NOT_CLUB_MEMBER`, 이미 다른 프로필에 연결한 계정이면 `ALREADY_EXISTS`(`accountId`)다(R41, [동아리 역할과 공연 역할 변경](../domain/aggregates.md#동아리-역할과-공연-역할-변경)). `accountId`에 `null`을 보내면 연결을 끊는다.
- 고친 뒤에도 다른 계정에 연결된 프로필이면 임원진은 이름, 주소, 계정 연결만 바꾼다. `bio`, `profilePublicConsent`, `instagramHandle`, `instagramPublicConsent`를 보내면 `ARTIST_LINKED`다. 연결된 계정 본인이 임원진이면 이 경로로도 바꾼다(R45). 부원은 마이페이지의 아티스트 공개(S087)에서 `PATCH /studio/me/artists/{artistId}`로 고친다(UC-31).
- 인스타그램 아이디는 앞의 `@` 하나와 앞뒤 공백을 지우고 소문자로 저장한다. 영문, 숫자, 마침표, 밑줄로 30자까지이고 아니면 400 `VALIDATION_FAILED`(`instagramHandle`)다. 빈 문자열과 `null`은 비운다. 외부 아티스트의 아이디는 임원진이 적는다(정할 것 20).
- `GET /studio/me/artists`는 동아리 이름 가나다 순으로 내 프로필과 그 동아리(`club`)를 준다. `PATCH /studio/me/artists/{artistId}`는 프로필 행을 잠근 뒤 연결을 읽어, 그 사이 연결이 끊겼으면 404다. 이름, 주소 이름, 한 줄 소개, 계정 연결은 받지 않는다(400).
- 외부 아티스트 유형 `guestType`과 학교 이름 `schoolName`은 계정을 연결하지 않은 프로필에만 있다(R59). 만들 때 `accountId`도 `guestType`도 보내지 않으면 학교 밖 `EXTERNAL`이다. `accountId`와 함께 `guestType`이나 `schoolName`을 보내거나, 다른 대학 `OTHER_SCHOOL`에 `schoolName`이 없거나, 학교 밖에 `schoolName`을 보내면 400 `VALIDATION_FAILED`이고 `errors`에 그 필드를 담는다.
- 수정은 잠근 프로필에 요청을 적용한 결과로 같은 규칙을 본다. 계정을 연결하면 두 값을 비우고, 학교 밖으로 바꾸면 학교 이름을 비운다. 연결을 끊거나 방출로 연결이 끊긴 프로필은 `guestType`이 `null`이고 임원진이 나중에 정한다. 연결된 프로필에 `guestType`이나 `schoolName`을 보내면 400이다.
- 두 값은 운영 응답(`StudioArtist`)에만 담고 관객 응답에는 넣지 않는다. 외부 아티스트의 학교 이름은 본인에게 공개 동의를 받지 않은 값이기 때문이다. 관객에게 보이려면 공개 동의를 먼저 정한다.
- 공연 참여자 화면의 "부원을 아티스트로"는 따로 경로를 두지 않는다. 구성원 목록(`GET /studio/clubs/{clubId}/members`)에서 아티스트 목록의 `account`에 있는 계정을 빼고 아직 연결하지 않은 부원을 고른다(R41). 그 사이 다른 임원진이 같은 부원을 연결하면 `ALREADY_EXISTS`(`accountId`)다.
- "이 공연 라인업에도 넣기"는 요청 둘이다. 아티스트를 만든 뒤(`POST /studio/clubs/{clubId}/artists`) 라인업에 넣는다(`PUT /studio/shows/{showId}/artists/{artistId}`). 아티스트는 `club`, 라인업은 `show` 컨텍스트이고 `club`은 `show`를 부르지 않으므로 한 요청으로 묶지 않는다([호출 규칙](contexts.md#호출-규칙)). 두 요청은 따로 커밋되므로 라인업에 넣지 못해도 만든 아티스트는 남는다. 화면은 등록한 것과 넣지 못한 것을 함께 알리고 아티스트 찾기에서 다시 넣게 한다.
- 라인업, 초대 한도, 초대 링크, 유입이 가리키는 아티스트는 그 외래 키가 삭제를 막고 `ARTIST_IN_USE`로 답한다(R7).
- 아티스트 사진도 소개처럼 연결된 계정의 것이다. 다른 계정에 연결된 프로필의 사진을 임원진이 올리거나 지우면 `ARTIST_LINKED`이고, 연결된 부원은 `/studio/me/artists/{artistId}/photo`로 올린다. 내 계정에 연결되지 않은 프로필은 그 경로에서 404다(R45).

### 학교 `school`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `GET /studio/campuses` | 학교 메일 도메인에 맞는 캠퍼스, 이름으로 캠퍼스 찾기 | — | UC-30, UC-01, UC-31 | 구현됨 |
| `GET /studio/campuses/{campusId}/departments` | 캠퍼스의 학과 목록 | — | UC-01, UC-31 | 구현됨 |

- 두 경로는 로그인 없이 읽는다. 가입의 프로필 설정이 세션 전에 쓰고, 공공 데이터라 개인정보가 없다([ADR 0018](../adr/0018-phone-verification.md)).

- 캠퍼스 찾기는 `emailDomain`과 `query` 가운데 하나만 받는다. 둘 다 보내거나 둘 다 빼면 400 `VALIDATION_FAILED`다.
- `emailDomain`은 메일 주소 전체가 아니라 @ 뒤만 받는다. 등록한 도메인과 그 아래 도메인이 맞고, 한 캠퍼스로 좁힌 도메인은 그 캠퍼스만 준다(R61). 맞는 학교가 없으면 빈 목록이다. 인증 코드 보내기도 같은 규칙으로 `NOT_SCHOOL_EMAIL`을 정하므로, 인증을 마친 메일이면 한 개 이상 나온다.
- 캠퍼스의 `name`은 학교 이름 뒤에 캠퍼스 이름을 붙인 화면용 이름이다. 캠퍼스가 하나뿐인 학교는 캠퍼스 이름이 `null`이고 `name`이 학교 이름이다.
- `query`는 학교 소속 선택 화면(D36)의 학교 찾기다. 띄어 쓴 낱말이 모두 화면용 이름에 들어 있는 캠퍼스를 20개까지 준다. 학교 이름이 `query`로 시작하는 캠퍼스가 먼저다. `%`와 `_`는 그냥 글자로 찾는다.
- 학과 목록은 고른 캠퍼스의 학과를 가나다 순으로 모두 준다. 캠퍼스 하나에 많아야 수백 개라 나누지 않는다. 없는 캠퍼스는 404다. 학과는 이름으로 가리키므로(R63) 화면은 고른 이름을 그대로 학교 소속에 보낸다(#155).

### 관리자 `club`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `GET /admin/club-applications` | 동아리 등록 신청 목록. `status`를 빼면 대기 중인 신청 | `STAGE_ADMIN` | UC-30 | 구현됨 |
| `GET /admin/club-applications/{applicationId}` | 동아리 등록 신청 상세 | `STAGE_ADMIN` | UC-30 | 구현됨 |
| `POST /admin/club-applications/{applicationId}/approve` | 동아리 등록 승인 | `STAGE_ADMIN` | UC-30 | 구현됨 |
| `POST /admin/club-applications/{applicationId}/reject` | 동아리 등록 반려 | `STAGE_ADMIN` | UC-30 | 구현됨 |
| `GET /admin/clubs` | 동아리 목록 | `STAGE_ADMIN` | UC-30 | 구현됨 |
| `GET /admin/clubs/{clubId}` | 동아리 상세(학교 연결 화면) | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `PUT /admin/clubs/{clubId}/campus` | 동아리를 캠퍼스에 잇기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `GET /admin/schools` | 학교 목록과 검색 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `POST /admin/schools` | 학교 등록 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `GET /admin/schools/{schoolId}` | 학교 상세 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `PATCH /admin/schools/{schoolId}` | 학교 이름 고치기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `POST /admin/schools/{schoolId}/campuses` | 캠퍼스 더하기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `PATCH /admin/schools/{schoolId}/campuses/{campusId}` | 캠퍼스 고치기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `PUT /admin/schools/{schoolId}/email-domains/{emailDomain}` | 메일 도메인 더하기와 좁히기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `DELETE /admin/schools/{schoolId}/email-domains/{emailDomain}` | 메일 도메인 빼기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `GET /admin/campuses` | 모든 캠퍼스 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `POST /admin/campuses/{campusId}/departments` | 학과 더하기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `PATCH /admin/campuses/{campusId}/departments/{departmentName}` | 학과 이름 고치기 | `STAGE_ADMIN` | UC-41 | 구현됨 |
| `DELETE /admin/campuses/{campusId}/departments/{departmentName}` | 학과 빼기 | `STAGE_ADMIN` | UC-41 | 구현됨 |

- 신청 목록은 오래된 순이다. 먼저 낸 신청부터 확인한다.
- 승인과 반려는 신청 행을 잠근 뒤 대기 상태일 때만 적는다. 늦게 온 결정은 `APPLICATION_DECIDED`다(R44). 승인하려는 동아리 주소를 그 사이 다른 동아리가 쓰면 `ALREADY_EXISTS`이고 신청은 대기로 남는다. 관리자가 이유를 적어 반려한다.
- 학교 관리 경로는 `club`이 받아 STAGE 관리자인지 확인한 뒤 `school` 파사드에 맡긴다. `school`은 `auth`를 부르지 않는 맨 아래 컨텍스트이기 때문이다([경계를 정한 곳](contexts.md#경계를-정한-곳) 9, [ADR 0016](../adr/0016-school-list.md)).
- 학교는 2026년 공공 데이터(한국대학교육협의회 대학 및 전문대학 정보)로 마이그레이션 0020에 넣었다. 학교 이름은 전체에서, 캠퍼스 이름은 학교 안에서 하나다. 캠퍼스 이름이 없는 캠퍼스는 학교마다 하나다(R62). 겹치면 409 `ALREADY_EXISTS`이고 `field`는 `name`이나 `campusName`이다.
- 학교를 등록하면 이름 없는 캠퍼스 하나와 메일 도메인 하나가 함께 생긴다. 메일 도메인은 `https://`나 @ 없이 `khu.ac.kr`처럼 적고, 대문자는 소문자로 바꿔 저장한다. 형식이 틀리면 400이다. `.ac.kr`가 아닌 도메인(예 `ewhain.net`)도 받는다.
- 메일 도메인은 학교 안에서 하나이고, 다른 학교와 같은 도메인도 받는다(예 한국폴리텍대학의 `kopo.ac.kr`). 그런 도메인의 학교 메일은 그 도메인을 가진 모든 학교의 캠퍼스에 맞는다. `PUT …/email-domains/{emailDomain}`의 `campusId`로 한 캠퍼스에 좁힌다. 다른 학교의 캠퍼스를 보내면 422 `REFERENCE_NOT_FOUND`(`campusId`)다.
- 학교와 캠퍼스는 지우지 않는다. 동아리와 신청이 가리키기 때문이다. 메일 도메인을 빼도 이미 낸 신청과 동아리는 그대로다.
- 학교 목록은 이름 순이고 `q`는 학교 이름에 들어간 글자로 찾는다. 학교는 400개쯤이라 나누지 않는다.
- 학과는 마이그레이션 0021에 공공 데이터(전국대학별학과정보표준데이터, 2025년 조사)로 넣었다([ADR 0017](../adr/0017-department-list.md)). 학교 상세의 캠퍼스마다 `departmentCount`가 있다. 학과 이름은 캠퍼스 안에서 하나이고, 더하거나 고칠 때 이어진 공백은 하나로 줄이고 앞뒤 공백은 지운다. 같은 캠퍼스에 같은 이름이 있으면 409 `ALREADY_EXISTS`(`name`), 없는 캠퍼스나 학과는 404다(R63). 경로의 학과 이름은 인코딩해 보낸다. `/`가 든 이름(예 `토목/환경공학부`)은 `%2F`로 적는다.
- 계정이 학교 소속으로 고른 학과는 빼지 못하고 409 `DEPARTMENT_IN_USE`다. 이름을 고치면 그 계정들의 학과도 함께 바뀐다(R63, 외래 키 ON UPDATE CASCADE).
- 동아리 상세의 `applicationSchoolName`과 `applicationEmailDomain`은 승인한 신청에 적힌 학교 이름과 학교 메일의 @ 뒤다. 학교 목록 전에 만든 동아리를 이을 때 관리자가 비교한다(S184). 학교 메일 주소 전체는 주지 않는다.
- STAGE 관리자 지정과 해제는 API가 아니라 서버 명령(`admin:grant`, `admin:revoke`)으로 한다([로컬 실행과 점검](../operations/README.md)).

### 공연 `show`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `GET /public/clubs/{clubSlug}/shows/{showSlug}` | 공연 페이지 | — | UC-22 | 구현됨 |
| `GET /public/clubs/{clubSlug}/shows/{showSlug}/performers/{artistSlug}` | 출연자 페이지 | — | UC-20, UC-22 | 구현됨 |
| `POST /studio/clubs/{clubId}/shows` | 공연 만들기 | `PRESIDENT` | UC-04, UC-40 | 구현됨 |
| `GET /studio/shows/{showId}` | 공연 정보 | `SHOW_PARTICIPANT`, `OFFICER` | UC-04, UC-07 | 구현됨 |
| `PATCH /studio/shows/{showId}` | 공연 정보와 공연 페이지 설정 수정 | `LEAD`, `OFFICER` | UC-04, UC-07, UC-40 | 구현됨 |
| `PUT /studio/shows/{showId}/poster` | 포스터 올리기. 포스터 색을 고른다([이미지](#이미지)) | `LEAD`, `OFFICER` | UC-04 | 구현됨 |
| `DELETE /studio/shows/{showId}/poster` | 포스터 지우기 | `LEAD`, `OFFICER` | UC-04 | 구현됨 |
| `POST /studio/shows/{showId}/photos` | 공연 대표 사진 한 장 더하기. 8장까지([이미지](#이미지)) | `LEAD`, `OFFICER` | UC-07 | 구현됨 |
| `DELETE /studio/shows/{showId}/photos/{photoId}` | 공연 대표 사진 지우기 | `LEAD`, `OFFICER` | UC-07 | 구현됨 |
| `GET /studio/shows/{showId}/preview` | 공연 페이지 미리보기 | `SHOW_PARTICIPANT`, `OFFICER` | UC-07 | 구현됨 |
| `GET /studio/shows/{showId}/artists` | 공연 아티스트 목록(라인업) | `SHOW_PARTICIPANT`, `OFFICER` | UC-05 | 구현됨 |
| `PUT /studio/shows/{showId}/artists/{artistId}` | 공연 아티스트 배정 | `OFFICER` | UC-05 | 구현됨 |
| `DELETE /studio/shows/{showId}/artists/{artistId}` | 공연 아티스트 해제 | `OFFICER` | UC-05 | 구현됨 |
| `POST /studio/shows/{showId}/publish` | 공개 | `LEAD`, `OFFICER` | UC-07 | 구현됨 |

- 공연 아티스트(라인업)는 공연을 연 동아리의 아티스트 프로필이다. 외부 아티스트도 넣는다(D27). 다른 동아리의 아티스트와 없는 아티스트를 배정하면 404다. 복합 외래 키 (`artist_id`, `club_id`)가 같은 동아리만 받는다(R50).
- 라인업은 순서를 저장하지 않는다. 공연 아티스트 목록, 공연 페이지의 `performers`, 재고 조회의 초대 한도 모두 아티스트 이름 가나다 순이고 같은 이름이면 주소 이름 순이다(정할 것 28, D33, R52). 순서 바꾸기 경로와 `LINEUP_CHANGED`는 #181에서 지웠다.
- 배정은 이미 있으면 그대로 둔다. 해제는 라인업에 없으면 그대로 둔다. 둘 다 공연 행을 먼저 잠근다. 그래서 한 공연의 라인업 변경은 하나씩 처리되고, 그 잠금 아래에서 읽은 시각으로 공연이 끝났으면(`showPhase` = `ENDED`) 409 `INVALID_SHOW_STATUS`다(정할 것 16). 두 경로 모두 바뀐 뒤의 라인업을 이름 순으로 돌려준다.
- 공연 아티스트 목록은 나누지 않고 라인업 전체를 한 번에 준다.
- 연결된 부원 계정은 그 공연의 아티스트 역할을 가진다(정할 것 18). 역할은 저장하지 않고 요청마다 라인업에서 읽으므로, 배정과 해제, 계정 연결과 해제, 부원 방출이 다음 요청에 바로 반영된다. 이 계산은 라인업을 가진 `show`가 하고 `auth`는 라인업을 읽지 않는다([유스케이스 배정](contexts.md#유스케이스-배정)).
- 라인업에 있는 아티스트는 지우지 못한다(`ARTIST_IN_USE`, R7). 공연 아티스트에서 빼도 이미 만든 초대 링크와 초대권은 유효하다.

### 예매·티켓 `booking`, `ticket`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `POST /public/shows/{showId}/bookings` | 일반 예매 | 인증 토큰 | UC-24 | 계획 |
| `POST /public/invite-links/lookup` | 초대 링크 확인 | — | UC-25 | 계획 |
| `POST /public/invite-links/redeem` | 초대 링크 사용 | 인증 토큰 | UC-25 | 계획 |
| `GET /public/shows/{showId}/my-ticket` | 다시 열기 | 인증 토큰 | UC-26 | 계획 |
| `POST /public/tickets/{ticketId}/cancel` | 관객 취소 | 인증 토큰 | UC-26 | 계획 |
| `GET /studio/shows/{showId}/inventory` | 재고 조회 | `OFFICER` | UC-08, UC-10 | 구현됨 |
| `PUT /studio/shows/{showId}/inventory` | 티켓 배정 설정 | `OFFICER` | UC-08 | 구현됨 |
| `POST /studio/shows/{showId}/inventory/reclaim` | 회수 | `OFFICER` | UC-10 | 계획 |
| `GET /studio/shows/{showId}/invite-links` | 초대 링크 목록 | `OFFICER` | UC-09 | 계획 |
| `POST /studio/shows/{showId}/invite-links` | 초대 링크 만들기 | `OFFICER` | UC-09 | 계획 |
| `POST /studio/shows/{showId}/invite-links/{inviteLinkId}/revoke` | 초대 링크 무효화 | `OFFICER` | UC-09 | 계획 |
| `GET /studio/shows/{showId}/tickets` | 예매 명단 | `LEAD`, `STAFF` | UC-11 | 계획 |
| `POST /studio/shows/{showId}/tickets/{ticketId}/cancel` | 운영진 취소 | `OFFICER` | UC-11 | 계획 |

- 티켓 배정 설정은 정원, 네 유형의 배정량, 초대 한도, 예매 오픈을 한 번에 보낸다. 처음 저장하면 재고 루트와 네 유형 행이 만들어지고, 그 전에는 재고 조회가 404다. 티켓 없는 공연(`NONE`)은 `TICKETING_DISABLED`이고, 공연 종료가 된 공연은 저장하지 않는다(`INVALID_SHOW_STATUS`, 정할 것 16). 공연 전이나 공연 중에는 바꿀 수 있다.
- 저장은 재고 루트를 잠근 뒤 네 유형 행을 잠그고, 그 뒤에 유효 티켓 수와 확보분을 읽어 판단한다. 그래서 같은 공연의 일반 예매, 초대 링크 만들기·사용, 회수와 차례로 처리되고, 읽은 사용량이 커밋까지 그대로다(R22–R24). 확보분의 만료는 잠금을 얻은 뒤의 DB 시각으로 판단한다.
- 판단 순서는 초대 한도의 아티스트(`REFERENCE_NOT_FOUND`, `field = artistId`), 배정량 합(`CAPACITY_EXCEEDED`), 초대 한도 합(`INVITE_QUOTA_OVER_ALLOCATION`), 유형별 사용량(`ALLOCATION_BELOW_USAGE`의 `ticketType`, `minimum`)이다. 화면은 `minimum`을 그 유형 칸의 최소값으로 보여 준다.
- 새로 한도를 주는 아티스트는 그 공연의 라인업에 있어야 한다(R50). 라인업에서 빠진 아티스트도 한도 행이 남아 있으면 다시 보낼 수 있다. 빠뜨린 출연자의 한도는 0이 되고, 초대 링크가 가리키지 않는 한도 행은 지운다.
- 한 출연자의 한도를 이미 쓴 수(유효 초대권과 확보분)보다 낮춰도 거부하지 않는다. 그 출연자의 잔량이 0이 될 뿐이고, 초대 링크는 유형 잔량 안에서만 만들어지므로(R23) 초과 발급은 생기지 않는다.
- 재고 조회의 초대 한도는 라인업의 아티스트를 모두 이름 가나다 순으로 담고(한도가 없으면 0), 그 뒤에 라인업에서 빠졌지만 한도 행이 남은 아티스트를 이름 가나다 순으로 담는다(정할 것 28). 화면은 이 목록 하나로 출연자 한도(S130)를 그린다.

### 검표 `checkin`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `POST /studio/shows/{showId}/check-ins` | QR 검표 | `LEAD`, `STAFF` | UC-17 | 계획 |
| `POST /studio/shows/{showId}/walk-ins` | 현장 발급 | `LEAD`, `STAFF` | UC-18 | 계획 |
| `GET /studio/shows/{showId}/manual-entries` | 수동 입장 목록 | `LEAD`, `STAFF` | UC-19 | 계획 |
| `POST /studio/shows/{showId}/manual-entries` | 수동 입장 대조 | `LEAD`, `STAFF` | UC-19 | 계획 |

### 통계 `stats`

| 메서드와 경로 | 하는 일 | 역할 | UC | 상태 |
| --- | --- | --- | --- | --- |
| `POST /public/shows/{showId}/visit-referrals` | 방문 유입 기록 | — | UC-22 | 구현됨 |
| `GET /studio/shows/{showId}/stats` | 통계 | `LEAD`, `OFFICER` | UC-12 | 계획 |
| `GET /studio/shows/{showId}/entry-status` | 입장 현황 | `LEAD`, `STAFF` | UC-12 | 계획 |

- 방문 유입은 관객 웹이 출연자 링크로 들어온 페이지를 처음 열 때 한 번 보낸다. 서버는 이메일, IP, 기기 식별자, 시각을 남기지 않으므로(R37) 같은 사람의 중복 방문을 가리지 않는다.
- 한 사람이 요청을 되풀이해 유입 수를 부풀리지 못하도록, 같은 클라이언트 주소에서 같은 공연에 1분 동안 20번까지 받고 넘으면 `RATE_LIMITED`와 `Retry-After`로 답한다. 학교 와이파이처럼 관객 여럿이 한 주소를 쓸 수 있어 넉넉하게 둔다. 공연을 찾기 전에 세므로 막힌 요청은 DB를 읽지 않는다.
- 이 기록은 API 프로세스의 메모리에만 두고 DB와 로그에는 남기지 않는다. 마지막 요청에서 1분이 지난 주소는 다음 요청이 없어도 10초 안에 지운다. API가 다시 시작해도 잊고, API를 여러 대로 늘리면 각자 센다. 공연 ID는 대소문자를 가리지 않고 같은 공연으로 센다. 클라이언트 주소는 운영진 로그인과 같이 관객 웹 서버가 넘긴 `X-Forwarded-For`에서 읽으므로, `TRUST_PROXY`에 관객 웹 서버와 그 앞 프록시도 적는다.
- 일반 예매 요청의 `referralArtistId`는 출연자 페이지에서 시작한 예매의 출연자다. 같은 트랜잭션에서 예매 유입을 남긴다.
- 입구는 없다(D47). 입구 경로와 `gates` 테이블은 #188에서 지웠다. 검표, 현장 발급, 수동 입장은 입구를 받지 않는다.
- 수동 입장은 스태프가 들여보낸 관객의 QR 토큰과 입장 시각으로 대조하고, 기록한 스태프를 남긴다. 공연 종료 예정 시각 뒤에도 대조를 받을지는 정하지 않았다(R33).

### 계획한 계약

아래 계약은 명세에 아직 없다. 기능 이슈에서 `openapi.yaml`에 `planned`로 먼저 넣고 구현하면서 `implemented`로 바꾼다.

| 이슈 | 계약 | 정하지 않은 것 |
| --- | --- | --- |
| #141 STUDIO 알림 | 요청할 때 계산하는 알림 경로. 오늘 예매 수 변화와 쓰지 않은 초대 링크 수(D54). 저장과 읽음 표시가 없다(정할 것 14) | — |
| #136 회원 탈퇴 | 탈퇴 경로(탈퇴 사유 항목, 선택 자유 입력, 비밀번호 확인). 바로 탈퇴하고 개인정보를 지우며, 입장 전 티켓 취소, 입장 기록과 예매 명단 익명화, 아티스트 연결 끊기를 한 트랜잭션에서 한다(정할 것 2) | — |
| #170 공연 장소 지도 | STUDIO 전용 주소 검색 경로(API 서버가 서버 키로 카카오를 부르고 사용량을 제한한다), 공연의 도로명 주소·건물 이름·좌표(약관이 허용하면 장소 ID). 지금의 `venueLocation`은 상세 위치 | 카카오 약관의 좌표·장소 ID 저장 범위(연동 전에 확인) |
| #184 개인정보 보관 기간 | 예매 명단 응답에서 공연 종료 30일 뒤 관객 이름, 이메일, 휴대전화 번호를 뺀다. 학교 메일은 결정 90일 뒤 지우고, 그 뒤 다시 신청하면 학교 메일 인증을 다시 요구한다(정할 것 34, 35) | 학교 메일을 지우는 방법(정기 작업 또는 조회 때) |
| #183 가입 약관 동의 | 계정 만들기 요청의 세 동의 항목, 계정의 동의 약관 버전과 시각, `Me`의 다시 동의 필요 여부(정할 것 9) | — |
| #157 소셜 로그인 | 카카오·Google 로그인과 계정 연결. 첫 공연(v0.8.0) 뒤에 다시 정한다(정할 것 21) | 연결 정책 |
| #39 예매 명단 | 표 화면에 맞춘 응답: 번호, 예매한 계정의 이름·이메일·휴대전화 번호, 유형, 상태, 발급 시각. 이름·이메일·휴대전화 검색, 상태·유형 필터, 네 가지 정렬, 50명씩 쪽 번호로 나누기(D50). 지금 명세의 인증 이메일과 커서 방식은 회원 예매(D16)와 함께 바꾼다 | 쪽 번호와 전체 수를 어떻게 셀지 |

## 정한 것

다른 문서에서 API 설계로 미룬 질문의 결정이다.

| 질문 | 결정 | 이유 |
| --- | --- | --- |
| API 경로 형식([용어 사전](../domain/glossary.md#표기-규칙)) | `/public`, `/studio` 접두사, kebab-case 복수형 리소스, 대상 아래의 동사 명령. 버전 접두사 없음 | 컨텍스트 문서의 두 API 구분이 경로에 드러나고, 명령 이름이 용어 사전과 같다. 웹과 API를 함께 배포하므로 버전을 둘 이유가 없다 |
| 이메일 인증 방식(A2) | 여섯 자리 인증 코드와 30분 인증 토큰 | 메신저 앱 안의 브라우저에서 공연 페이지를 연 관객이 메일 앱으로 옮겨 가도 같은 화면에서 코드만 입력하면 된다. 메일 보안 검사가 링크를 먼저 열어 일회용 링크를 써 버리는 일이 없다 |
| 로그인 상태 유지([ERD](erd.md#계정과-권한-동아리)) | DB에 해시를 저장하는 세션 토큰. 마지막 사용 뒤 7일, 로그인 뒤 30일 | 로그아웃하면 바로 막힌다. 권한은 요청마다 DB에서 확인하므로 세션을 조회하는 비용이 더 들지 않는다 |
| (지움) 입구를 만드는 권한([ERD](erd.md#검표-알림-통계)) | 입구를 두지 않는다(D47, [ADR 0012](../adr/0012-check-in-without-gates.md)). 처음에는 공연 대표가 만들고 스태프가 고르게 했다. 경로와 테이블은 #188에서 지웠다 | 대학 공연은 입구를 나눌 만큼 크지 않다. 같은 티켓을 한 번만 승인하는 보장은 입구와 상관없다(R32) |
| 오류 응답 형식과 코드([컨텍스트](contexts.md#관객-api와-운영-api)) | RFC 9457에 `code`를 더한 형식, [오류 코드](#오류-코드) 목록 | 표준 형식이라 Fastify와 클라이언트 도구가 그대로 다룬다. 화면은 문구가 아니라 코드로 분기한다 |
| 공연 진행 상태를 알리는 방법([ADR 0010](../adr/0010-scope-without-live-progress.md)) | 응답할 때 계산해 담고, 화면이 다음 경계 시각에 스스로 바꾼다 | 일정만으로 정해지는 값이라 연결을 유지하거나 다시 물을 필요가 없다. 서버와 화면이 같은 구간 규칙을 쓴다 |
| 공개가 예매 준비를 읽는 방법([ADR 0015](../adr/0015-publish-readiness-port.md)) | `show`가 읽기 전용 포트를 정하고 `booking`이 구현해 시작할 때 넘긴다. 잠금은 공연 행 다음 재고 순서다 | 공개 규칙과 공연 상태 전이를 `show` 한곳에 두면서 컨텍스트 의존 방향을 지킨다. 같은 공연 행 잠금으로 공개와 티켓 배정 설정이 차례로 처리된다 |
| 이미지 업로드와 주소([ADR 0009](../adr/0009-image-upload.md)) | API가 파일을 받아 다시 저장하고, 응답에는 비공개 버킷의 서명된 주소를 담는다 | 형식 확인과 메타데이터 제거를 한곳에서 한다. 공개 동의를 거두면 새 응답에서 빠지고 이미 받은 주소도 두 시간 안에 닫힌다 |

## 다시 볼 것

- 이전 이미지 객체를 지우다 실패하면 아무 행도 가리키지 않는 객체가 남는다. 운영 버킷을 만들 때(#58) 수명 주기 규칙과 함께 정리 방법을 정한다.
- 리허설에서 수동 입장 기록 방식이 정해지면(UC-19) 대조 요청의 필드를 고친다. 지금은 QR 토큰으로 티켓을 찾는다.
- 관객 계정은 D16으로 정했다. #33, #35에서 인증 토큰 대신 회원의 계정 세션으로 예매하고 내 티켓에서 연다.
- 로그인 시도 기록은 API 프로세스마다 따로 센다. API를 여러 대로 늘리면 기록을 함께 세는 방법을 검토한다.
