# 로컬 실행 및 점검

## 실행 환경

Node.js 22.14 이상과 pnpm 10.32.1을 준비한다. 루트에서 `pnpm install --frozen-lockfile` 후 `pnpm dev`를 실행한다. 프로덕션 모드 API는 `pnpm build:api` 후 `pnpm --filter @stage/api start`로 실행한다.

| 변수 | 위치 | 기본 동작 |
| --- | --- | --- |
| HOST, PORT | 루트 .env 또는 API 프로세스 환경 | 127.0.0.1, 8080 |
| DATABASE_URL | 루트 .env 또는 API 프로세스 환경 | 미설정 시 DB 점검만 실패 |
| POSTGRES_PORT, POSTGRES_PASSWORD | 루트 .env | 로컬 Compose의 포트와 초기 암호 |
| STAGE_API_URL | 두 웹 앱의 .env.local 또는 프로세스 환경 | http://127.0.0.1:8080 |

루트 .env.example을 복사한 뒤 포트나 암호를 바꾸면 DATABASE_URL도 함께 수정한다. 기존 PostgreSQL 볼륨은 첫 초기화 시 지정한 암호를 유지한다. 운영 자격 증명을 저장소에 넣지 않는다.

## DB 점검

1. `pnpm infra:up` 후 `docker compose -f infra/compose.yaml ps`로 상태를 확인한다. 외부 PostgreSQL을 쓴다면 DATABASE_URL만 설정한다.
2. `pnpm db:check`는 Drizzle로 SELECT 1을 실행하고 연결을 닫는다. DB가 없거나 응답하지 않으면 실패한다.
3. API에서 /actuator/health는 200이고 /readyz는 503이면 DB 주소, 사용자, 포트와 접근 권한부터 확인한다. 환경값을 변경했다면 API를 재시작한다.
4. `pnpm infra:down`은 로컬 PostgreSQL 볼륨을 유지한다.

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
