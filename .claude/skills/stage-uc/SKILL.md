---
name: stage-uc
description: STAGE의 유스케이스(UC) 구현 이슈를 이슈 확인부터 PR까지 진행하는 순서. Claude는 API, 계약, DB, 테스트, 문서만 맡고 화면과 웹 코드는 Codex에 넘긴다. "#23 바로 ㄱㄱ", "UC-01 구현하자", "다음 이슈 하자", "다음 백엔드 이슈"처럼 [Feat] UC 이슈나 API 기능 이슈를 시작할 때 사용한다. 사용자가 이슈 번호만 말해도 그 이슈가 UC나 API 기능이면 이 스킬을 쓴다.
---

# UC 구현 순서

규칙의 원본은 루트와 앱별 AGENTS.md, CONTRIBUTING.md, docs다. 이 스킬은 순서만 담는다. 규칙이 서로 다르게 읽히면 AGENTS.md와 docs를 따른다.

UC 이슈에서 Claude는 API, 계약, DB, 테스트, 문서를 한 PR에 담는다. 프론트엔드는 Codex가 맡는다. 화면뿐 아니라 웹 서버의 API 호출 코드, 쿠키, 링크 미리보기, 화면 e2e도 Codex 몫이다. 그래서 apps/web, apps/studio, packages/ui의 코드는 고치지 않고, 프론트가 지켜야 할 것은 문서와 화면 이슈에 적는다(5단계).

순서가 중요한 이유는 두 가지다. 첫째, 규칙(R번호)을 먼저 모아야 테스트 목록이 빠지지 않는다. 둘째, 계약(openapi.yaml)을 먼저 정해야 API와 Codex의 화면이 같은 모양을 본다.

## 1. 이슈와 브랜치

- `gh issue view N`으로 완료 조건, 검증 방법, 마일스톤, 연결된 UC 번호를 확인한다.
- `git status`로 관련 없는 변경이 있는지 보고 보존한다. 최신 main에서 `feat/N-설명` 브랜치를 만든다.
- 이슈 본문에 화면, 웹 코드, 화면 e2e 항목이 있으면 화면 이슈(지금은 #133)로 옮긴다. 이슈 본문에는 옮겼다고 적고 이유를 댓글로 남긴다.
- 구현하다 범위가 이슈와 달라지면 이슈 본문을 고치고 이유를 댓글로 남긴다.

## 2. 문서 읽기

아래 순서로 읽는다. 앞 문서의 결정을 뒤 문서가 따르기 때문이다.

| 문서 | 볼 것 |
| --- | --- |
| `docs/domain/use-cases.md`의 `### UC-NN` | 기본 흐름, 예외 흐름, 통과 조건 |
| `docs/domain/aggregates.md`의 규칙 표 | UC 열에 이 UC가 있는 R번호와 보장 수단, "동시 변경 처리"의 해당 절 |
| `docs/architecture/contexts.md`의 유스케이스 배정 | 요청을 받는 모듈, 부르는 컨텍스트 |
| `docs/architecture/erd.md` | 쓰는 테이블과 제약조건 이름 |
| `docs/architecture/api.md`, `openapi.yaml` | 경로, `x-stage-roles`, 오류 코드, 요청 키와 큐시트 버전 규칙 |
| `docs/domain/glossary.md` | 코드 이름 |
| `docs/planning/screens.md` | 이 UC의 화면 번호(S번호)와 화면이 보여 줄 상태와 정보 |

시안은 API가 줄 상태와 정보를 정할 때 참고한다. 계약은 openapi.yaml이다. 시안이 도메인 규칙과 부딪치면(예: 관객에게 남은 수량 표시) 구현하기 전에 사용자에게 알린다.

읽은 뒤에는 R번호마다 그 규칙을 무엇이 막는지 한 줄로 적어 둔다(DB 제약, 잠금, 서비스 코드 중 무엇인지). 이 목록이 6단계의 테스트 목록이 된다. 사전에 없는 용어가 필요하면 glossary.md에 먼저 넣는다.

## 3. 계약

- openapi.yaml에 경로가 이미 있으면 구현이 명세를 따른다.
- 명세를 바꿔야 하면 아래를 한 커밋에 함께 바꾼다.
  1. openapi.yaml
  2. `pnpm api:generate` 실행. `packages/api-client/src/schema.ts`는 직접 고치지 않고 생성 결과의 diff만 확인한다.
  3. api.md 표
  4. 새 오류 코드라면 `apps/api/src/common/error-codes.ts`

  `test/openapi.test.ts`와 `test/problem.test.ts`가 이 넷이 서로 어긋나면 실패한다.
- 호환되지 않는 변경은 커밋 제목에 `!`를 붙이고 본문에 `BREAKING CHANGE:`를 적는다.

## 4. API 구현

`apps/api/src/<컨텍스트>/` 안의 배치는 contexts.md의 "NestJS 모듈 구조 초안"을 따른다.

| 파일 | 할 일 |
| --- | --- |
| `domain/` | 규칙과 계산. Nest, Drizzle, pg를 import하지 않으며 lint가 이를 막는다. DB 없이 단위 테스트한다. |
| `*.repository.ts` | `TransactionService.executor()`로 쿼리한다. 이 컨텍스트의 테이블만 쓴다. |
| `*.service.ts` | `TransactionService.run()`으로 트랜잭션을 연다. 실패해도 이어 갈 단계는 `savepoint()`로 감싼다. 규칙 위반은 `AppError(code, fields)`로 던진다. |
| `<컨텍스트>.facade.ts` | 다른 컨텍스트가 부를 것만 둔다. 모듈의 `exports`에는 파사드만 넣는다. |
| `public.controller.ts`, `studio.controller.ts` | 관객 API와 운영 API를 나눈다. 본문과 경로 값은 `ZodPipe`로 검증한다. 관객 응답 스키마는 운영 스키마에서 빼지 말고 따로 정의한다. |

- 생성자 의존성에는 `@Inject(...)`를 붙인다. tsx에서는 데코레이터 메타데이터가 없기 때문이다.
- 운영 경로에는 공연 역할 확인을 붙인다(#26 이후 `auth`가 제공한다).
- 관객 응답에 인증 이메일, 운영진 메모, 다른 관객의 티켓이 섞이지 않았는지 contexts.md의 "관객 응답에서 빼는 필드" 표와 대조한다.
- 새 테이블이나 제약조건이 필요하면 apps/api/AGENTS.md의 DB 변경 절차를 따른다.

## 5. 프론트에 넘길 것

apps/web, apps/studio, packages/ui의 코드는 고치지 않는다. 대신 Codex가 화면을 만들 때 볼 것을 남긴다.

- **문서:** 프론트가 지켜야 할 것을 api.md와 openapi.yaml의 경로 설명에 적는다. 부르는 시점과 횟수, 웹 서버가 넘길 헤더(예: 방문 유입의 `X-Forwarded-For`), 오류 코드별 처리가 여기에 들어간다. 화면은 오류를 `title`이 아니라 `code`로 분기한다.
- **화면 이슈:** 화면 이슈(지금은 #133)에 한 줄을 더한다. 화면 번호, 쓰는 경로, 오류 코드별 안내, 화면 e2e를 적는다. API PR이 병합되기 전이면 "PR #N 병합 뒤"라고 적는다.
- **검토:** Codex의 화면 PR을 검토할 때 계약에 없는 값을 기대하지 않는지, 관객 화면에 운영 전용 정보가 나오지 않는지 본다.

## 6. 테스트

| 확인할 것 | 위치 | 실행 |
| --- | --- | --- |
| 상태 코드, 본문, 관객 응답 필드, 권한 | `apps/api/test/*.test.ts` (실제 어댑터에서 `app.inject`) | `pnpm check` |
| `domain/` 계산 | `apps/api/test/*.test.ts` | `pnpm check` |
| 제약조건, 경합, 롤백 | `apps/api/test/db/*.test.ts` | 격리된 DB에서 `pnpm test:db` |
| 사용자 흐름 | `tests/e2e/*.spec.ts` | 화면 e2e는 Codex가 화면과 함께 만든다. API PR에서는 CI의 `pnpm e2e`로 기존 흐름이 깨지지 않았는지만 본다 |

- 2단계의 R번호 목록이 모두 테스트에 대응하는지 확인한다.
- 경합 규칙(마지막 한 장, 검표와 취소)은 `Promise.all`로 요청을 동시에 보내 PostgreSQL에서 확인한다.
- DB 테스트는 트랜잭션을 롤백해 행을 남기지 않는다.

## 7. 격리된 DB

개발 DB(5432)가 아니라 별도 프로젝트와 볼륨의 테스트 DB를 쓴다. 테스트 데이터와 마이그레이션 실험이 개발 데이터를 건드리지 않게 하기 위해서다.

```bash
POSTGRES_PORT=55432 POSTGRES_PASSWORD=stage-test \
  docker compose -p stage-test -f infra/compose.yaml up -d --wait postgres
export DATABASE_URL=postgres://stage:stage-test@127.0.0.1:55432/stage
pnpm db:migrate && pnpm test:db && pnpm db:check
# 테스트가 행을 남기지 않았는지 확인한다(모두 0이어야 한다)
docker exec stage-test-postgres-1 psql -U stage -d stage -tAc "select count(*) from accounts"
docker compose -p stage-test -f infra/compose.yaml stop
```

Windows PowerShell에서는 환경 변수를 `$env:DATABASE_URL = "..."`처럼 설정한다.

## 8. 문서

- 구현하면서 정한 것이 docs와 다르면 docs를 먼저 고친다. 새 규칙은 aggregates.md에, 서비스 경계·정합성·배포 방식의 변경은 docs/adr에 적는다.
- docs가 바뀌었으면 병합 후 Notion 반영이 필요하다. PR 본문의 "남은 작업과 주의점"에 적어 둔다.

## 9. 검증과 PR

1. `pnpm check`, `pnpm build`를 실행한다. DB를 바꿨으면 7단계도 실행한다.
2. 빌드 결과(`apps/api/dist/main.js`)를 한 번 띄워 curl로 바뀐 경로를 확인한다. tsx와 tsc의 차이는 테스트만으로 드러나지 않을 수 있다. 다른 프로세스가 포트를 쓰고 있으면 다른 포트로 띄우고, 확인이 끝나면 띄운 프로세스를 끈다.
3. 커밋은 `feat(scope): 한국어 요약` 형식으로 쓴다. scope는 컨텍스트 이름이나 `api`다.
4. PR 본문은 템플릿을 채운다. 이슈 완료 조건마다 어디서 충족했는지 적고, 화면 이슈로 옮긴 항목도 적는다. 실행한 검사와 실행하지 못한 검사를 이유와 함께 나눈다. `pnpm e2e`를 로컬에서 돌리지 않았으면 CI에서 확인한다고 적는다. `Closes #N`을 달고 이슈의 마일스톤을 붙인다.
5. CI를 기다린다. Codex 리뷰가 달리거나 병합이 BLOCKED이면 `codex-triage` 스킬로 처리한다.
6. 병합은 사용자가 요청한 뒤 Squash and Merge로 한다.
