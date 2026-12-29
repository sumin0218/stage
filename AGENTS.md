# STAGE 작업 지침

## 작업 전

- [기획서](docs/planning/README.md)와 변경할 앱의 AGENTS.md에서 사용자 흐름과 완료 조건을 확인한다. 계획과 실측 결과를 구분한다.
- 변경 목록을 살피고 관련 없는 작업을 보존한다. Node.js 22.14 이상, pnpm 10.32.1과 Turborepo를 사용한다. 의존성은 해당 워크스페이스에 추가하고 잠금 파일은 pnpm으로 갱신한다.

## 브랜치와 PR

- [기여 가이드](CONTRIBUTING.md)의 이슈, 브랜치, PR, CI, Squash and Merge 흐름을 따른다. main에 직접 커밋하거나 푸시하지 않는다.
- 연결할 이슈를 먼저 확인하고 없으면 만든다. 최신 main에서 `{type}/{issue-number}-{description}` 브랜치를 만들고 한 브랜치에서 한 이슈만 다룬다.
- 커밋 메시지와 PR 제목은 `type(scope): 한국어 요약`으로 쓴다. PR 본문은 템플릿을 채우고 `Closes #N`으로 이슈를 연결한다.
- 병합은 CI가 통과하고 사용자가 요청한 뒤 Squash and Merge로 한다. 푸시한 커밋을 다시 쓰거나 강제 푸시하지 않는다.

## 변경 위치

- 관객은 apps/web, 운영진은 apps/studio, 공유 화면은 packages/ui, NestJS와 Fastify 서버는 apps/api에서 작업한다.
- 도메인 용어와 코드 이름은 [용어 사전](docs/domain/glossary.md)을 따른다. 새 용어는 사전에 먼저 추가한다.
- 계약은 docs/architecture/openapi.yaml에 기록한다. 변경 후 `pnpm api:generate`를 실행하고 생성 타입, 호출 코드와 API 테스트를 함께 확인한다. schema.ts는 직접 편집하지 않는다.
- 서버 전용 Drizzle 스키마나 환경값을 웹 패키지에 노출하지 않는다. 관객 응답에서 비공개 메모와 연락처를 제외하고 서버에서 공연별 권한을 확인한다.
- DB 변경은 [API 지침](apps/api/AGENTS.md)을 따른다. 서비스 경계, 정합성, 배포 방식의 변경은 docs/adr에 기록한다.
- 화면의 색, 글꼴, 사진, 컴포넌트, 배치를 바꾸는 PR은 [디자인 문서](docs/design/README.md)를 같은 PR에서 실제 코드에 맞게 고친다. 디자인 언어의 원칙을 바꾸는 결정은 PR 본문에 따로 적어 사용자가 정하게 한다.
- 설계·기획 문서의 원본은 docs다. docs 변경이 main에 병합되면 Notion의 STAGE 페이지 아래 같은 문서를 갱신하고 페이지 맨 위에 원본 경로와 반영한 커밋을 적는다. Notion에서 직접 고치지 않는다.

## 검증

- `pnpm check`와 `pnpm build`를 실행한다. 공통 계약이나 사용자 흐름을 변경하면 `pnpm e2e`, DB 변경은 격리된 PostgreSQL에서 `pnpm db:check`와 관련 테스트를 실행한다.
- Compose 변경은 `docker compose -f infra/compose.yaml config -q`로 확인한다. 비밀값과 실제 관객 정보, 티켓 QR은 커밋하지 않는다.
- 실험 결과에는 환경, 재현 명령, 오류율과 정합성 확인 결과를 남긴다. 실행한 검사와 미실행 항목을 구분한다.
