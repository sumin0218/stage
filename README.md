<p align="center">
  <img src="docs/assets/stage/logo.png" alt="STAGE 로고" width="180" />
</p>

<h1 align="center">STAGE</h1>

<p align="center"><strong>대학 공연을 여는 사람과 보러 가는 사람을 잇는 웹 서비스</strong></p>

## Product Deck

<details open>
<summary>STAGE 제품 소개</summary>

<img src="docs/assets/stage/stage-showcase.webp" alt="STAGE 제품 소개. 흩어진 대학 공연 정보와 예매를 하나의 팸플릿으로 연결합니다. 관객은 LIVE에서 공연을 찾고 예매하며 QR로 입장합니다. 동아리 운영진은 STUDIO에서 공연을 준비하고 공개해 예매와 입장을 관리합니다." width="100%" />

</details>

덱의 화면은 **STAGE-All-v6 시안**에서 캡처했습니다. 실제 구현 현황은 [GitHub 이슈](https://github.com/sumin0218/stage/issues)에서 확인할 수 있습니다.

## Architecture

- [STAGE LIVE](apps/web)와 [STAGE STUDIO](apps/studio)는 각각 Next.js 웹 앱이며 [공용 API](apps/api)를 사용합니다.
- API는 NestJS와 Fastify로 실행하며, Drizzle ORM으로 PostgreSQL에 연결합니다.
- UI와 API 클라이언트는 모노레포의 [공용 패키지](packages)에서 관리합니다. API 클라이언트 타입은 OpenAPI 명세에서 생성합니다.

[실행 구조](docs/architecture/README.md) · [컨텍스트와 모듈 경계](docs/architecture/contexts.md) · [ERD](docs/architecture/erd.md)

## Docs

- [제품 기획](docs/planning/README.md) · [유스케이스](docs/domain/use-cases.md) · [용어 사전](docs/domain/glossary.md)
- [디자인 언어](docs/design/README.md) · [OpenAPI 명세](docs/architecture/openapi.yaml)
- [로컬 개발 및 운영](docs/operations/README.md) · [기여 가이드](CONTRIBUTING.md) · [에이전트 지침](AGENTS.md)
- [아키텍처 결정 기록](docs/adr)

## Tech Stack

| 영역 | 기술 |
| --- | --- |
| 언어·런타임 | <img alt="TypeScript" src="https://camo.githubusercontent.com/67d571e92f36b404c3b1535d10a807456d813d8609a20c7dedb8163682818b15/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f547970655363726970742d3331373843363f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d74797065736372697074" /> <img alt="Node.js 22.14+" src="https://camo.githubusercontent.com/90c6a24d17a7daa5cd33ea82d8a93fafd719082507aad522a8cea81cba7aaf50/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4e6f64652e6a735f32322e31342532422d3433383533443f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d6e6f6465646f746a73" /> |
| 웹 | <img alt="Next.js" src="https://camo.githubusercontent.com/bb681ecbac82eb1306ee85da86052328ed4b6afa51554e0e090d382f2b244541/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4e6578742e6a732d3135313531353f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d6e657874646f746a73" /> <img alt="React" src="https://camo.githubusercontent.com/7a5d90a9ab2fdadd9fdb6f60166e22623ed49f35f8d389e973ae7598ef9d6f26/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f52656163742d3038374541343f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d7265616374" /> |
| API | <img alt="NestJS" src="https://camo.githubusercontent.com/d79f9d52cf0f189cdcbff7f4535f428912dfcb9131c2d3e60cb2505639f67027/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4e6573744a532d4530323334453f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d6e6573746a73" /> <img alt="Fastify" src="https://camo.githubusercontent.com/bfef3c7d1b130312221277e0ba79b79ecd686ff67052c6f299c8e8df6dd60cfb/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f466173746966792d3232323232323f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d66617374696679" /> <img alt="OpenAPI" src="https://camo.githubusercontent.com/e28a2eb9c13c09f02300e9c54187222aed76ad3bd82f9c18f96dbb84d0426e27/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4f70656e4150492d3439364232303f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d6f70656e617069696e6974696174697665" /> |
| 데이터·이미지 | <img alt="PostgreSQL" src="https://camo.githubusercontent.com/d8423ee9e4ed5c4eb7afcdf88a9f4c68b523342706a53e014d1e5002d6ca1302/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f506f737467726553514c2d3431363941313f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d706f737467726573716c" /> <img alt="Drizzle ORM" src="https://camo.githubusercontent.com/7d972654af209d59ddb11e44e7fc787a45fb7933e5da4449191b706cbc9a3840/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f4472697a7a6c655f4f524d2d3435353930413f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d6472697a7a6c65" /> <img alt="Amazon S3" src="https://camo.githubusercontent.com/75a9297b96447d42d131c95ec0c9d8a31e190e30ed97d07fe04ecd9831c60e0e/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f416d617a6f6e5f53332d3533373732433f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d616d617a6f6e7333" /> |
| 빌드·테스트 | <img alt="pnpm" src="https://camo.githubusercontent.com/519daddc31ec24a5c84b558e9a78a250278f21de7afe70f1c9865a625e94a372/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f706e706d2d3641344230363f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d706e706d" /> <img alt="Turborepo" src="https://camo.githubusercontent.com/673d2ab45b10ee046cb30c59458156610a94a5f350c9d7c54c4f52500fefaf42/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f547572626f7265706f2d3236323433323f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465266c6f676f3d747572626f7265706f" /> <img alt="Playwright" src="https://camo.githubusercontent.com/591dd9057fe08d1d80961b60e3ab6a49749fb275d4060e2e9ce5f393ace4a9bc/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f506c61797772696768742d3230354334323f7374796c653d666f722d7468652d6261646765266c6f676f436f6c6f723d7768697465" /> |

## 로컬 실행과 검증

<details>
<summary>개발 환경 설정과 검증 명령</summary>

### 빠른 시작

Node.js 22.14 이상과 pnpm 10.32.1을 사용합니다. 저장소 루트에서 실행하세요.

~~~sh
npm install --global pnpm@10.32.1
pnpm install --frozen-lockfile
pnpm dev
~~~

`pnpm dev`는 세 앱을 함께 실행합니다. 데이터베이스를 시작하지 않아도 LIVE 첫 화면에서 ‘API 연결됨’을 확인할 수 있습니다. API를 따로 실행할 때는 두 터미널에서 각각 `pnpm dev:api`와 `pnpm dev:web`을 사용하세요.

| 앱 | 주소 | 역할 |
| --- | --- | --- |
| [web](apps/web) | [localhost:3000](http://localhost:3000) | 관객용 Next.js |
| [studio](apps/studio) | [localhost:3001](http://localhost:3001) | 운영진용 Next.js |
| [api](apps/api) | [localhost:8080/actuator/health](http://localhost:8080/actuator/health) | NestJS, Fastify, Drizzle ORM, PostgreSQL |

### PostgreSQL 연결

1. 루트의 `.env.example`을 `.env`로 복사합니다. 기존 파일이 있으면 필요한 값만 추가합니다.
2. Docker Compose에서 `pnpm infra:up`을 실행합니다. 로컬 PostgreSQL, Redis와 메일 확인용 Mailpit이 시작됩니다. Redis는 향후 실시간 이벤트 전달을 위한 선택 사항입니다.
3. PostgreSQL이 준비되면 `pnpm db:check`로 실제 쿼리를 실행하고 `pnpm db:migrate`로 테이블을 만듭니다. 이미 실행 중인 API는 환경 파일을 변경한 뒤 재시작합니다.
4. [localhost:8080/readyz](http://localhost:8080/readyz)가 200을 반환하는지 확인합니다. DB 주소가 없거나 연결에 실패하면 503을 반환합니다.
5. 로컬 서비스를 중지할 때는 `pnpm infra:down`을 실행합니다.

인증 메일은 다른 터미널에서 `pnpm dev:worker`로 알림 작업자를 실행하면 [localhost:8025](http://localhost:8025)의 Mailpit에 도착합니다.

DB 주소와 포트를 바꾸는 방법과 테스트 DB에서 마이그레이션을 확인하는 방법은 [운영 문서](docs/operations/README.md)에 있습니다. 테이블은 [ERD](docs/architecture/erd.md)를 따릅니다.

### 저장소 구성

- [apps/api/src](apps/api/src)에서 서버와 연결 풀을 관리합니다. [DB 작업 지침](apps/api/AGENTS.md)에 스키마 변경 절차가 있습니다.
- [packages/ui](packages/ui)와 [packages/api-client](packages/api-client)는 두 웹 앱이 공유합니다. API 타입은 OpenAPI 명세에서 생성합니다.
- [infra](infra)는 로컬 Compose와 API Dockerfile, [tests](tests)는 Playwright와 k6 시나리오를 담습니다.

### 검증 명령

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

</details>

## Maintainers

저장소 소유자 [@sumin0218](https://github.com/sumin0218)

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sumin0218/stage/badge)](https://scorecard.dev/viewer/?uri=github.com/sumin0218/stage)
