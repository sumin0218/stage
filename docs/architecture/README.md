# STAGE 실행 구조

~~~mermaid
flowchart LR
  W["관객 웹 · 3000"] --> C["@stage/api-client"]
  S["운영진 웹 · 3001"] --> C
  C -->|GET /actuator/health| A["NestJS + Fastify · 8080"]
  O["운영 점검"] -->|GET /readyz| A
  A --> D["DatabaseService · Drizzle + pg"]
  D -->|SELECT 1| P[(PostgreSQL)]
  A -->|PUT, DELETE 객체| I[("이미지 저장소 · S3")]
  B["브라우저"] -->|서명된 GET 주소| I
~~~

두 웹 앱은 서버에서 API에 요청한다. 2초 안에 정상 응답을 받지 못하면 하단에 연결 확인 안내를 표시한다. 별도의 브라우저용 DB 설정은 필요하지 않다.

| 경로 | 의미 | 결과 |
| --- | --- | --- |
| GET /actuator/health | HTTP 요청 처리 가능 여부 | 200 UP |
| GET /readyz | 설정된 PostgreSQL에 쿼리 가능 여부 | 200 UP 또는 503 DOWN |

API 내부에서는 환경값을 Zod로 검사하고 DatabaseService가 pg 연결 풀을 생성한다. DATABASE_URL이 없으면 연결 풀 없이 시작한다. 종료 시 풀을 닫는다. 두 경로 모두 내부 설정과 쿼리 오류를 반환하지 않는다.

관객 API(`/public`)와 운영 API(`/studio`)의 경로, 인증, 오류 코드, 실시간 진행 화면은 [API 설계](api.md)에 정했고 각 컨텍스트를 구현하는 이슈에서 만든다. 두 웹 앱은 토큰을 웹 서버의 httpOnly 쿠키에 두고 서버에서 API를 부른다. 브라우저가 API에 직접 붙는 곳은 실시간 진행 화면의 SSE뿐이다.

포스터와 사진은 API가 요청 본문으로 받아 sharp로 형식을 확인하고 크기를 줄인 뒤, 메타데이터 없이 비공개 S3 버킷에 올린다. DB에는 객체 키만 두고, 응답에는 두 시간 뒤 만료되는 서명된 GET 주소를 담는다. 브라우저는 이 주소로 S3에서 이미지를 바로 받으므로 이미지 요청이 API를 거치지 않는다. 브라우저가 S3에 바로 올리는 방식과 공개 버킷을 고르지 않은 이유는 [ADR 0009](../adr/0009-image-upload.md)에 있다. 저장소는 `S3_BUCKET`으로 켜고, 설정하지 않으면 업로드는 503이고 이미지 주소는 비어 있다. 로컬은 compose의 MinIO를 쓴다([로컬 실행과 점검](../operations/README.md#이미지-저장소)).

[OpenAPI 명세](openapi.yaml)를 바꾼 뒤 `pnpm api:generate`를 실행한다. `apps/api/test/openapi.test.ts`가 관객 응답의 필드와 API 설계 문서의 경로·오류 코드 표를 명세와 대조한다. API 안의 모듈은 [컨텍스트와 모듈 경계](contexts.md)를, 테이블과 제약조건은 [ERD](erd.md)를 따른다.
