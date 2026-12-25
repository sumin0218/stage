# STAGE 작업 지침

## 작업 전

- [기획서](docs/planning/README.md)와 변경할 앱의 AGENTS.md에서 사용자 흐름과 완료 조건을 확인한다. 계획과 실측 결과를 구분한다.
- 변경 목록을 살피고 관련 없는 작업을 보존한다. Node.js 22.14 이상, pnpm 10.32.1과 Turborepo를 사용한다. 의존성은 해당 워크스페이스에 추가하고 잠금 파일은 pnpm으로 갱신한다.

## 변경 위치

- 관객은 apps/web, 운영진은 apps/studio, 공유 화면은 packages/ui, NestJS와 Fastify 서버는 apps/api에서 작업한다.
- 계약은 docs/architecture/openapi.yaml에 기록한다. 변경 후 `pnpm api:generate`를 실행하고 생성 타입, 호출 코드와 API 테스트를 함께 확인한다. schema.ts는 직접 편집하지 않는다.
- 서버 전용 Drizzle 스키마나 환경값을 웹 패키지에 노출하지 않는다. 관객 응답에서 비공개 메모와 연락처를 제외하고 서버에서 공연별 권한을 확인한다.
- DB 변경은 [API 지침](apps/api/AGENTS.md)을 따른다. 서비스 경계, 정합성, 배포 방식의 변경은 docs/adr에 기록한다.

## 검증

- `pnpm check`와 `pnpm build`를 실행한다. 공통 계약이나 사용자 흐름을 변경하면 `pnpm e2e`, DB 변경은 격리된 PostgreSQL에서 `pnpm db:check`와 관련 테스트를 실행한다.
- Compose 변경은 `docker compose -f infra/compose.yaml config -q`로 확인한다. 비밀값과 실제 관객 정보, 티켓 QR은 커밋하지 않는다.
- 실험 결과에는 환경, 재현 명령, 오류율과 정합성 확인 결과를 남긴다. 실행한 검사와 미실행 항목을 구분한다.
