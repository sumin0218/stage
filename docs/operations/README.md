# 로컬 실행 및 점검

## 실행 환경

Node.js 22.14 이상과 pnpm 10.32.1을 준비한다. 루트에서 `pnpm install --frozen-lockfile` 후 `pnpm dev`를 실행한다. 프로덕션 모드 API는 `pnpm build:api` 후 `pnpm --filter @stage/api start`로 실행한다.

| 변수 | 위치 | 기본 동작 |
| --- | --- | --- |
| HOST, PORT | 루트 .env 또는 API 프로세스 환경 | 127.0.0.1, 8080 |
| DATABASE_URL | 루트 .env 또는 API 프로세스 환경 | 미설정 시 DB 점검만 실패 |
| POSTGRES_PORT, POSTGRES_PASSWORD | 루트 .env | 로컬 Compose의 포트와 초기 암호 |
| SMTP_URL | 루트 .env 또는 알림 작업자 환경 | 미설정 시 알림 작업자가 시작하지 않는다. 로컬은 smtp://127.0.0.1:1025 |
| MAIL_FROM | 루트 .env 또는 알림 작업자 환경 | STAGE <no-reply@stage.localhost> |
| MAILPIT_SMTP_PORT, MAILPIT_UI_PORT | 루트 .env | 로컬 Compose의 메일 서버 포트. 1025, 8025 |
| SMS_PROVIDER | 루트 .env 또는 API 프로세스 환경 | 인증 문자를 보내는 곳([ADR 0018](../adr/0018-phone-verification.md)). 미설정 시 문자를 보내지 않고 휴대전화 인증이 503이다. 로컬과 e2e는 `mail`로 두어 문자를 SMTP_URL의 Mailpit에 `<번호>@sms.stage.test` 메일로 보낸다. 배포는 `solapi` |
| SOLAPI_API_KEY, SOLAPI_API_SECRET, SOLAPI_SENDER | API 프로세스 환경 | SMS_PROVIDER=solapi일 때 셋 다 필요하다. 발신번호는 숫자만 적는다. 저장소에 넣지 않는다 |
| SMS_DAILY_LIMIT | 루트 .env 또는 API 프로세스 환경 | 하루(09:00 KST부터) 보낼 문자 수. SOLAPI의 하루 한도와 같게 두면 넘기 전에 503으로 멈춘다. 미설정 시 세지 않는다 |
| S3_BUCKET | 루트 .env 또는 API 프로세스 환경 | 미설정 시 이미지 업로드가 503이고 이미지 주소는 비어 있다. 로컬은 stage-images |
| S3_REGION | 루트 .env 또는 API 프로세스 환경 | ap-northeast-2 |
| S3_ENDPOINT | 루트 .env 또는 API 프로세스 환경 | 미설정 시 AWS S3. 로컬은 http://127.0.0.1:9000 이고, 설정하면 경로 방식 주소를 쓴다 |
| S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY | 루트 .env 또는 API 프로세스 환경 | 둘 다 미설정 시 AWS SDK의 기본 자격 증명(ECS 작업 역할 등). 로컬은 MinIO 계정 |
| STORAGE_PORT, STORAGE_CONSOLE_PORT, STORAGE_PASSWORD | 루트 .env | 로컬 Compose의 MinIO 포트와 암호. 9000, 9001 |
| TRUST_PROXY | 루트 .env 또는 API 프로세스 환경 | 미설정 시 API에 직접 연결한 주소를 클라이언트 주소로 본다. 배포에서는 운영진 웹 서버, 관객 웹 서버와 그 앞 프록시의 주소나 CIDR을 쉼표로 적는다. 로그인 시도 제한, 방문 유입 제한, 인증 문자 요청 제한(R65)이 이 주소로 센다([API 설계](../architecture/api.md#운영진-로그인)) |
| STAGE_API_URL | 두 웹 앱의 .env.local 또는 프로세스 환경 | http://127.0.0.1:8080 |
| MAILPIT_URL | e2e를 실행하는 셸 | http://127.0.0.1:8025 |

루트 .env.example을 복사한 뒤 포트나 암호를 바꾸면 DATABASE_URL도 함께 수정한다. 기존 PostgreSQL 볼륨은 첫 초기화 시 지정한 암호를 유지한다. 운영 자격 증명을 저장소에 넣지 않는다.

## DB 점검

1. `pnpm infra:up` 후 `docker compose -f infra/compose.yaml ps`로 상태를 확인한다. 외부 PostgreSQL을 쓴다면 DATABASE_URL만 설정한다.
2. `pnpm db:check`는 Drizzle로 SELECT 1을 실행하고 연결을 닫는다. DB가 없거나 응답하지 않으면 실패한다.
3. API에서 /actuator/health는 200이고 /readyz는 503이면 DB 주소, 사용자, 포트와 접근 권한부터 확인한다. 환경값을 변경했다면 API를 재시작한다.
4. `pnpm infra:down`은 로컬 PostgreSQL 볼륨을 유지한다.

## STAGE 관리자 지정

STAGE 관리자는 화면이나 API가 아니라 서버에서 실행하는 명령으로만 지정하고 해제한다(D14, [ADR 0008](../adr/0008-club-registration.md)). 관리자가 된 계정은 스튜디오의 관리자 화면(`/admin`)에서 동아리 등록 신청을 승인하거나 반려한다.

1. 지정할 사람이 스튜디오에서 계정을 먼저 만든다.
2. `pnpm build`로 API를 빌드하고, 대상 DB의 DATABASE_URL을 설정한 셸에서 아래 명령을 실행한다.
3. 명령은 계정 ID만 출력한다. 이메일은 출력과 로그에 남기지 않는다. 계정이 없는 이메일이면 종료 코드 1로 끝난다.

~~~sh
pnpm --filter @stage/api admin:grant <계정 이메일>
pnpm --filter @stage/api admin:revoke <계정 이메일>
~~~

컨테이너에서는 API 이미지에서 `node dist/cli/stage-admin.js grant <계정 이메일>`을 한 번 실행한다. 관리자 여부는 요청마다 DB에서 확인하므로, 해제하면 다음 요청부터 관리자 API가 403이다.

## 이미지 저장소

포스터와 사진은 S3 호환 저장소에 둔다([ADR 0009](../adr/0009-image-upload.md)). 로컬에서는 Compose의 MinIO를 쓴다.

1. `pnpm infra:up`으로 MinIO를 함께 띄운다. 관리 화면은 http://127.0.0.1:9001 이고 계정은 `stage`와 STORAGE_PASSWORD다.
2. 루트 .env에 S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY를 넣고 `pnpm storage:init`으로 버킷을 만든다. 버킷이 이미 있으면 그대로 둔다.
3. API를 다시 시작한다. 업로드한 이미지는 응답의 서명된 주소로 열린다. 주소를 바꾸거나 서명 없이 열면 403이다.

- MinIO는 공식 이미지 배포를 멈췄으므로 Chainguard가 빌드한 이미지를 쓴다. 무료로 받는 태그는 `latest`뿐이다.
- 이 이미지의 기본 사용자로는 Compose 볼륨에 쓰지 못해 컨테이너를 root로 실행한다. 로컬 개발용이고 127.0.0.1에만 연다.
- `pnpm infra:down`은 이미지 볼륨을 유지한다. 운영 버킷과 권한은 AWS 배포 구성(#58)에서 만든다.

## 메일과 알림 작업자

인증 메일과 티켓 안내 메일은 API가 보내지 않는다. API는 발송 대기 이벤트를 기록하고, 따로 실행하는 알림 작업자가 메일을 보낸다([ERD](../architecture/erd.md#검표-알림-통계)). 로컬에서는 Compose의 Mailpit이 모든 메일을 받아 두므로 실제 주소로 메일이 나가지 않는다. 작업자가 보내는 메일은 인증 메일(계정, 학교 메일, 관객)과 동아리 등록 신청의 결과 메일이다.

1. `pnpm infra:up`으로 Mailpit을 함께 띄운다. 받은 메일은 http://127.0.0.1:8025 에서 본다.
2. 루트 .env에 `SMTP_URL`을 넣고 API와 다른 터미널에서 `pnpm dev:worker`를 실행한다. 빌드한 작업자는 `pnpm --filter @stage/api start:worker`로 실행한다.
3. 작업자는 발송 대기 이벤트를 1초마다 확인하고 4개를 함께 처리한다. 처리를 마친 이벤트는 `status`가 `SENT`나 `FAILED`가 되고 `payload`가 비워진다. `FAILED`의 원인은 `last_error_code`에 남는다.
4. 작업자를 여러 개 띄워도 같은 이벤트를 함께 보내지 않는다(R36). 메일을 보낸 직후 완료를 기록하기 전에 작업자가 멈추면 그 메일은 한 번 더 갈 수 있다.

컨테이너에서는 API와 같은 이미지에 명령만 `node dist/worker.js`로 바꿔 실행한다. 운영 메일 서비스는 AWS 배포 구성(#58)에서 정한다.

## e2e

`pnpm e2e`는 빌드한 API, 알림 작업자, 두 웹 앱을 띄우고 Playwright로 390px 화면을 확인한다. 계정 만들기 흐름(UC-01)은 작업자가 Mailpit에 보낸 인증 메일에서 인증 코드를 읽고, API가 Mailpit에 보낸 문자 메일에서 인증번호를 읽는다. Playwright 설정이 API에 `SMS_PROVIDER=mail`과 `TRUST_PROXY=127.0.0.1`을 준다.

1. `pnpm build`로 빌드하고 8080, 3000, 3001 포트를 비워 둔다.
2. 마이그레이션을 적용한 DB의 DATABASE_URL과 Mailpit의 SMTP_URL을 설정한다. Mailpit 화면 주소가 http://127.0.0.1:8025 가 아니면 MAILPIT_URL도 설정한다.
3. 처음 한 번 `pnpm exec playwright install chromium`으로 Playwright가 쓰는 브라우저를 받는다.
4. `pnpm e2e`를 실행한다. 테스트가 만든 계정은 지우지 않으므로 개발 DB 대신 테스트 DB를 쓴다.

~~~sh
POSTGRES_PORT=55432 POSTGRES_PASSWORD=stage-test MAILPIT_SMTP_PORT=51025 MAILPIT_UI_PORT=58025 \
  docker compose -p stage-test -f infra/compose.yaml up -d --wait postgres mailpit
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage pnpm db:migrate
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage SMTP_URL=smtp://127.0.0.1:51025 \
  MAILPIT_URL=http://127.0.0.1:58025 pnpm e2e
~~~

CI는 PostgreSQL과 Mailpit 서비스 컨테이너를 띄워 같은 순서로 실행한다.

## 마이그레이션과 컨테이너

테이블은 컨텍스트 폴더의 `{컨텍스트}.schema.ts`에 있고 apps/api/src/database/schema.ts가 모아 내보낸다. 마이그레이션은 apps/api/drizzle에 있다. 0000은 Drizzle이 생성한 테이블이고, 0001은 Drizzle이 표현하지 못하는 순번의 DEFERRABLE UNIQUE와 진행 이력 트리거를 직접 쓴 것이다. 0002는 Drizzle이 생성한 세션 테이블이다. 0003은 동아리 역할을 대표·임원진·부원으로 바꾸고, 동아리마다 가장 먼저 관리자가 된 한 명을 대표로, 나머지 관리자를 임원진으로 옮긴다([ERD](../architecture/erd.md#drizzle-스키마), [ADR 0007](../adr/0007-club-roles.md)). 0004는 Drizzle이 생성한 동아리 등록 신청과 STAGE 관리자 테이블, 인증 용도 `SCHOOL`과 발송 대기 이벤트 `CLUB_APPLICATION_DECIDED`다. 이미 있는 동아리는 신청 행 없이 그대로 남는다([ADR 0008](../adr/0008-club-registration.md)). 0005는 Drizzle이 생성한 동아리 가입 링크 테이블이다. 토큰은 SHA-256 해시만 남는다([ERD](../architecture/erd.md#표기-규칙)). 0006은 직접 쓴 마이그레이션으로, 공연 역할을 공연 대표·스태프·아티스트로 바꾸고 `show_staff`를 `show_participants`로 옮긴다. 무대 담당과 입장 담당, 공연마다 가장 먼저 된 한 명을 뺀 나머지 공연 대표는 스태프가 된다. 공연 중 순서 변경 기록 종류 `REORDER`와 그 열도 지운다([ADR 0007](../adr/0007-club-roles.md)).

1. 스키마를 바꾼 뒤 `pnpm db:generate --name {변경 내용}`으로 SQL을 만들고 검토한다. 직접 써야 하는 SQL은 `pnpm db:generate --custom --name {변경 내용}`으로 빈 파일을 만들어 넣는다. 적용한 마이그레이션은 고치지 않는다.
2. 개발 DB와 다른 Compose 프로젝트로 테스트 DB를 띄운다. 프로젝트 이름이 다르므로 볼륨도 따로 생긴다.
3. 대상 DATABASE_URL을 확인한 뒤 `pnpm db:migrate`로 적용하고 `pnpm test:db`로 제약조건을 확인한다. DB 테스트는 트랜잭션마다 롤백하므로 행을 남기지 않는다. 동시 요청을 확인하는 테스트만 행을 커밋하고 끝나면 지운다. 그래서 테스트 파일은 하나씩 실행한다.
4. 다 쓴 테스트 DB는 볼륨까지 지운다.

~~~sh
POSTGRES_PORT=55432 POSTGRES_PASSWORD=stage-test docker compose -p stage-test -f infra/compose.yaml up -d --wait postgres
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage pnpm db:migrate
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage pnpm test:db
docker compose -p stage-test -f infra/compose.yaml down -v
~~~

CI는 빈 PostgreSQL에 마이그레이션을 적용한 뒤 `pnpm test:db`를 실행한다. 커밋한 마이그레이션이 스키마와 달라 `pnpm db:generate`가 새 파일을 만들면 실패한다.

루트에서 `docker build -f infra/docker/api.Dockerfile -t stage-api:local .`로 API 이미지를 만든다. 컨테이너는 8080에서 요청을 받는다. 컨테이너의 127.0.0.1은 컨테이너 자신을 가리키므로 DB는 컨테이너에서 접근 가능한 주소를 사용한다.
