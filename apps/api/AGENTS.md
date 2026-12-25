# STAGE API

- NestJS 모듈을 공연, 예매, 검표 등 사용자 흐름별로 만든다. Fastify 환경을 유지하고 Express 전용 요청·응답 타입에 의존하지 않는다.
- 개발과 테스트는 tsx를 사용한다. 생성자 의존성은 @Inject로 명시하고 실제 앱과 같은 어댑터에서 app.inject로 HTTP 계약을 테스트한다.
- 환경값은 src/config.ts에서 검증한다. DATABASE_URL, SQL 오류 원문, 개인정보는 응답이나 로그로 보내지 않는다.
- PostgreSQL 연결은 DatabaseService의 풀을 공유한다. 연결이 없으면 DB가 필요한 요청은 명확하게 실패시킨다. 프로세스 상태 확인은 DB 장애와 분리한다.
- 합의한 테이블을 src/database/schema.ts에서 내보낸다. 루트에서 `pnpm db:generate`로 SQL과 메타데이터를 생성하고 변경 내용을 검토한 뒤 테스트 DB에 `pnpm db:migrate`로 적용한다. 서버 시작 시 자동으로 스키마를 변경하지 않는다.
- 예매 구현 시 정원 차감과 발급은 한 트랜잭션으로 묶는다. 마지막 한 장 경합, 검표와 취소 경합, 재시도를 PostgreSQL에서 확인한다.
- `pnpm test:api`, `pnpm build:api`, `pnpm --filter @stage/api typecheck`로 확인한다. DB 연결은 `pnpm db:check`로 따로 검증한다.
