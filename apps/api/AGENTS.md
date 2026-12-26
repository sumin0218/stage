# STAGE API

- NestJS 모듈은 [컨텍스트와 모듈 경계](../../docs/architecture/contexts.md)를 따른다. 다른 컨텍스트의 테이블을 직접 쿼리하지 않고 그 컨텍스트가 내보낸 파사드만 부른다. Fastify 환경을 유지하고 Express 전용 요청·응답 타입에 의존하지 않는다.
- 개발과 테스트는 tsx를 사용한다. 생성자 의존성은 @Inject로 명시하고 실제 앱과 같은 어댑터에서 app.inject로 HTTP 계약을 테스트한다.
- HTTP 계약은 [API 설계](../../docs/architecture/api.md)를 따른다. 오류는 `application/problem+json`과 오류 코드로 보내고, 관객 응답 스키마는 운영 스키마와 따로 만든다. 명세를 바꾸면 `test/openapi.test.ts`가 관객 응답 필드와 문서 표를 대조한다.
- 환경값은 src/config.ts에서 검증한다. DATABASE_URL, SQL 오류 원문, 개인정보는 응답이나 로그로 보내지 않는다.
- PostgreSQL 연결은 DatabaseService의 풀을 공유한다. 연결이 없으면 DB가 필요한 요청은 명확하게 실패시킨다. 프로세스 상태 확인은 DB 장애와 분리한다.
- 테이블은 [ERD](../../docs/architecture/erd.md)를 따라 그 데이터를 가진 컨텍스트 폴더의 `{컨텍스트}.schema.ts`에 정의하고 src/database/schema.ts에서 모아 내보낸다. 제약조건과 인덱스에는 ERD 표기 규칙의 이름을 직접 붙인다. Drizzle이 표현하지 못하는 DEFERRABLE 제약조건과 트리거는 `pnpm db:generate --custom`으로 만든 마이그레이션에 직접 쓴다. 루트에서 `pnpm db:generate`로 SQL과 메타데이터를 생성하고 변경 내용을 검토한 뒤 테스트 DB에 `pnpm db:migrate`로 적용한다. 적용한 마이그레이션은 고치지 않고 새 마이그레이션을 더한다. 서버 시작 시 자동으로 스키마를 변경하지 않는다.
- 규칙과 보장 수단은 [Aggregate와 비즈니스 규칙](../../docs/domain/aggregates.md)을 따르고, 새 규칙은 그 문서에 먼저 적는다. 예매 구현 시 정원 차감과 발급은 한 트랜잭션으로 묶는다. 마지막 한 장 경합, 검표와 취소 경합, 재시도를 PostgreSQL에서 확인한다.
- `pnpm test:api`, `pnpm build:api`, `pnpm --filter @stage/api typecheck`로 확인한다. DB 연결은 `pnpm db:check`로, 제약조건은 마이그레이션을 적용한 격리된 DB에서 `pnpm test:db`로 따로 검증한다. DB 테스트는 트랜잭션을 롤백해 행을 남기지 않는다.
