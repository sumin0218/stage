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
| STAGE_API_URL | 두 웹 앱의 .env.local 또는 프로세스 환경 | http://127.0.0.1:8080 |

루트 .env.example을 복사한 뒤 포트나 암호를 바꾸면 DATABASE_URL도 함께 수정한다. 기존 PostgreSQL 볼륨은 첫 초기화 시 지정한 암호를 유지한다. 운영 자격 증명을 저장소에 넣지 않는다.

## DB 점검

1. `pnpm infra:up` 후 `docker compose -f infra/compose.yaml ps`로 상태를 확인한다. 외부 PostgreSQL을 쓴다면 DATABASE_URL만 설정한다.
2. `pnpm db:check`는 Drizzle로 SELECT 1을 실행하고 연결을 닫는다. DB가 없거나 응답하지 않으면 실패한다.
3. API에서 /actuator/health는 200이고 /readyz는 503이면 DB 주소, 사용자, 포트와 접근 권한부터 확인한다. 환경값을 변경했다면 API를 재시작한다.
4. `pnpm infra:down`은 로컬 PostgreSQL 볼륨을 유지한다.

## 메일과 알림 작업자

인증 메일과 티켓 안내 메일은 API가 보내지 않는다. API는 발송 대기 이벤트를 기록하고, 따로 실행하는 알림 작업자가 메일을 보낸다([ERD](../architecture/erd.md#검표-알림-통계)). 로컬에서는 Compose의 Mailpit이 모든 메일을 받아 두므로 실제 주소로 메일이 나가지 않는다.

1. `pnpm infra:up`으로 Mailpit을 함께 띄운다. 받은 메일은 http://127.0.0.1:8025 에서 본다.
2. 루트 .env에 `SMTP_URL`을 넣고 API와 다른 터미널에서 `pnpm dev:worker`를 실행한다. 빌드한 작업자는 `pnpm --filter @stage/api start:worker`로 실행한다.
3. 작업자는 발송 대기 이벤트를 1초마다 확인하고 4개를 함께 처리한다. 처리를 마친 이벤트는 `status`가 `SENT`나 `FAILED`가 되고 `payload`가 비워진다. `FAILED`의 원인은 `last_error_code`에 남는다.
4. 작업자를 여러 개 띄워도 같은 이벤트를 함께 보내지 않는다(R36). 메일을 보낸 직후 완료를 기록하기 전에 작업자가 멈추면 그 메일은 한 번 더 갈 수 있다.

컨테이너에서는 API와 같은 이미지에 명령만 `node dist/worker.js`로 바꿔 실행한다. 운영 메일 서비스는 AWS 배포 구성(#58)에서 정한다.

## 마이그레이션과 컨테이너

테이블은 컨텍스트 폴더의 `{컨텍스트}.schema.ts`에 있고 apps/api/src/database/schema.ts가 모아 내보낸다. 마이그레이션은 apps/api/drizzle에 있다. 0000은 Drizzle이 생성한 테이블이고, 0001은 Drizzle이 표현하지 못하는 순번의 DEFERRABLE UNIQUE와 진행 이력 트리거를 직접 쓴 것이다([ERD](../architecture/erd.md#drizzle-스키마)).

1. 스키마를 바꾼 뒤 `pnpm db:generate --name {변경 내용}`으로 SQL을 만들고 검토한다. 직접 써야 하는 SQL은 `pnpm db:generate --custom --name {변경 내용}`으로 빈 파일을 만들어 넣는다. 적용한 마이그레이션은 고치지 않는다.
2. 개발 DB와 다른 Compose 프로젝트로 테스트 DB를 띄운다. 프로젝트 이름이 다르므로 볼륨도 따로 생긴다.
3. 대상 DATABASE_URL을 확인한 뒤 `pnpm db:migrate`로 적용하고 `pnpm test:db`로 제약조건을 확인한다. DB 테스트는 트랜잭션마다 롤백하므로 행을 남기지 않는다.
4. 다 쓴 테스트 DB는 볼륨까지 지운다.

~~~sh
POSTGRES_PORT=55432 POSTGRES_PASSWORD=stage-test docker compose -p stage-test -f infra/compose.yaml up -d --wait postgres
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage pnpm db:migrate
DATABASE_URL=postgresql://stage:stage-test@127.0.0.1:55432/stage pnpm test:db
docker compose -p stage-test -f infra/compose.yaml down -v
~~~

CI는 빈 PostgreSQL에 마이그레이션을 적용한 뒤 `pnpm test:db`를 실행한다. 커밋한 마이그레이션이 스키마와 달라 `pnpm db:generate`가 새 파일을 만들면 실패한다.

루트에서 `docker build -f infra/docker/api.Dockerfile -t stage-api:local .`로 API 이미지를 만든다. 컨테이너는 8080에서 요청을 받는다. 컨테이너의 127.0.0.1은 컨테이너 자신을 가리키므로 DB는 컨테이너에서 접근 가능한 주소를 사용한다.
