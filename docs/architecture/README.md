# STAGE 실행 구조

~~~mermaid
flowchart LR
  W["관객 웹 · 3000"] --> C["@stage/api-client"]
  S["운영진 웹 · 3001"] --> C
  C -->|GET /actuator/health| A["NestJS + Fastify · 8080"]
  O["운영 점검"] -->|GET /readyz| A
  A --> D["DatabaseService · Drizzle + pg"]
  D -->|SELECT 1| P[(PostgreSQL)]
~~~

두 웹 앱은 서버에서 API에 요청한다. 2초 안에 정상 응답을 받지 못하면 하단에 연결 확인 안내를 표시한다. 별도의 브라우저용 DB 설정은 필요하지 않다.

| 경로 | 의미 | 결과 |
| --- | --- | --- |
| GET /actuator/health | HTTP 요청 처리 가능 여부 | 200 UP |
| GET /readyz | 설정된 PostgreSQL에 쿼리 가능 여부 | 200 UP 또는 503 DOWN |

API 내부에서는 환경값을 Zod로 검사하고 DatabaseService가 pg 연결 풀을 생성한다. DATABASE_URL이 없으면 연결 풀 없이 시작한다. 종료 시 풀을 닫는다. 두 경로 모두 내부 설정과 쿼리 오류를 반환하지 않는다.

[OpenAPI 명세](openapi.yaml)를 바꾼 뒤 `pnpm api:generate`를 실행한다. [기획서](../planning/README.md)의 공연과 예매 데이터 모델은 후속 설계 대상이다. API 안의 모듈은 [컨텍스트와 모듈 경계](contexts.md)를 따른다.
