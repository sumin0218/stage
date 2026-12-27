# STAGE

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sumin0218/stage/badge)](https://scorecard.dev/viewer/?uri=github.com/sumin0218/stage)

대학 공연 동아리가 한 번 작성한 큐시트를 관객용 팸플릿과 현장 진행 화면에 함께 쓰는 서비스입니다. 친구의 출연 순서가 바뀌어도 관심 무대를 따라가고, 무료 자유석 공연에서는 예매와 입장까지 이어지는 경험을 목표로 합니다.

[기획서](docs/planning/README.md) · [용어 사전](docs/domain/glossary.md) · [유스케이스](docs/domain/use-cases.md) · [Aggregate](docs/domain/aggregates.md) · [아키텍처](docs/architecture/README.md) · [컨텍스트](docs/architecture/contexts.md) · [ERD](docs/architecture/erd.md) · [API 설계](docs/architecture/api.md) · [API 명세](docs/architecture/openapi.yaml) · [기술 결정](docs/adr/0002-nestjs.md) · [운영](docs/operations/README.md) · [디자인 언어](docs/design/README.md) · [개발 지침](AGENTS.md) · [기여 가이드](CONTRIBUTING.md)

## 현재 구현 범위

관객·운영진용 Next.js 초기 화면과 NestJS API가 연결되어 있습니다. 두 앱은 서버에서 API 응답을 확인합니다. PostgreSQL에 연결하면 Drizzle로 데이터베이스 상태도 확인할 수 있습니다. 공연 등록, 예매, 검표, 실시간 큐시트는 설계 단계입니다.

## 빠른 시작

Node.js 22.14 이상과 pnpm 10.32.1을 사용합니다. 저장소 루트에서 실행하세요.

~~~sh
npm install --global pnpm@10.32.1
pnpm install --frozen-lockfile
pnpm dev
~~~

`pnpm dev`는 세 앱을 함께 실행합니다. 데이터베이스를 시작하지 않아도 두 웹 앱에서 ‘API 연결됨’을 확인할 수 있습니다. API를 따로 실행할 때는 두 터미널에서 각각 `pnpm dev:api`와 `pnpm dev:web`을 사용하세요.

| 앱 | 주소 | 역할 |
| --- | --- | --- |
| [web](apps/web) | [localhost:3000](http://localhost:3000) | 관객용 Next.js |
| [studio](apps/studio) | [localhost:3001](http://localhost:3001) | 운영진용 Next.js |
| [api](apps/api) | [localhost:8080/actuator/health](http://localhost:8080/actuator/health) | NestJS, Fastify, Drizzle ORM, PostgreSQL |

## PostgreSQL 연결

1. 루트의 `.env.example`을 `.env`로 복사합니다. 기존 파일이 있으면 필요한 값만 추가합니다.
2. Docker Compose에서 `pnpm infra:up`을 실행합니다. 로컬 PostgreSQL, Redis와 메일 확인용 Mailpit이 시작됩니다. Redis는 향후 실시간 이벤트 전달을 위한 선택 사항입니다.
3. PostgreSQL이 준비되면 `pnpm db:check`로 실제 쿼리를 실행하고 `pnpm db:migrate`로 테이블을 만듭니다. 이미 실행 중인 API는 환경 파일을 변경한 뒤 재시작합니다.
4. [localhost:8080/readyz](http://localhost:8080/readyz)가 200을 반환하는지 확인합니다. DB 주소가 없거나 연결에 실패하면 503을 반환합니다.
5. 로컬 서비스를 중지할 때는 `pnpm infra:down`을 실행합니다.

인증 메일은 다른 터미널에서 `pnpm dev:worker`로 알림 작업자를 실행하면 [localhost:8025](http://localhost:8025)의 Mailpit에 도착합니다.

DB 주소와 포트를 바꾸는 방법과 테스트 DB에서 마이그레이션을 확인하는 방법은 [운영 문서](docs/operations/README.md)에 있습니다. 테이블은 [ERD](docs/architecture/erd.md)를 따릅니다.

## 저장소 구성

- [apps/api/src](apps/api/src)에서 서버와 연결 풀을 관리합니다. [DB 작업 지침](apps/api/AGENTS.md)에 스키마 변경 절차가 있습니다.
- [packages/ui](packages/ui)와 [packages/api-client](packages/api-client)는 두 웹 앱이 공유합니다. API 타입은 OpenAPI 명세에서 생성합니다.
- [infra](infra)는 로컬 Compose와 API Dockerfile, [tests](tests)는 Playwright와 k6 시나리오를 담습니다.

## 검증 명령

| 명령 | 확인 내용 |
| --- | --- |
| `pnpm check` | 린트, 타입 검사, Fastify 요청 테스트 |
| `pnpm build` | API와 두 웹 앱 프로덕션 빌드 |
| `pnpm build:api` · `pnpm test:api` | API만 빌드 또는 테스트 |
| `pnpm api:generate` | OpenAPI에서 TypeScript 타입 생성 |
| `pnpm db:generate` · `pnpm db:migrate` | Drizzle 스키마에서 마이그레이션 생성, DATABASE_URL의 DB에 적용 |
| `pnpm test:db` | 마이그레이션을 적용한 격리된 DB에서 제약조건 테스트 |
| `pnpm exec playwright install chromium` | 브라우저 설치 |
| `pnpm e2e` | 빌드된 세 앱을 실행해 모바일 화면과 API 연결 확인 |
| `k6 run tests/load/health.js` | 실행 중인 API의 상태 확인 경로에 10초간 요청 전송 |

E2E는 먼저 `pnpm build`를 실행하고 3000, 3001, 8080 포트를 비운 뒤 진행하세요. [CI](.github/workflows/ci.yml)는 빈 PostgreSQL에 마이그레이션을 적용해 DB 테스트를 실행하고, OpenAPI 타입과 마이그레이션이 원본과 맞는지도 검사합니다.
