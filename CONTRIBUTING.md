# 기여 가이드

STAGE는 GitHub Flow로 작업한다. `main`은 항상 CI를 통과한 상태로 유지하고, 모든 변경은 이슈에서 시작해 PR로 병합한다. 혼자 작업할 때도 같은 과정을 거쳐 어떤 문제를 발견했고 무엇을 고민했으며 어떻게 검증했는지를 이슈와 PR에 남긴다.

개발 환경과 검증 명령은 [README](README.md)를, 코드 작성 규칙은 [작업 지침](AGENTS.md)과 각 앱의 AGENTS.md를 따른다.

## 작업 흐름

1. **이슈 작성:** 문제와 배경, 완료 조건, 검증 방법을 적고 마일스톤을 지정한다.
2. **브랜치 생성:** 최신 `main`에서 이슈 번호를 넣은 브랜치를 만든다.
3. **설계 기록:** 서비스 경계, 정합성, 배포 방식에 영향을 주는 변경은 `docs/`와 `docs/adr`에 먼저 정리한다.
4. **구현과 커밋:** 한 커밋에는 한 가지 변경만 담는다.
5. **검증:** `pnpm check`와 `pnpm build`를 실행한다. 공통 계약이나 사용자 흐름을 바꾸면 `pnpm e2e`를, DB를 바꾸면 격리된 PostgreSQL에서 `pnpm db:check`와 관련 테스트를 더한다.
6. **PR 생성:** 템플릿을 채우고 CI 통과를 확인한다.
7. **병합:** 리뷰를 반영한 뒤 Squash and Merge로 병합한다. 작업 브랜치는 병합 후 자동으로 삭제된다.

~~~sh
git switch main
git pull --ff-only
git switch -c feat/12-ticket-booking
# 구현, 검증, 커밋
git push -u origin feat/12-ticket-booking
gh pr create
~~~

## 브랜치

~~~text
{type}/{issue-number}-{description}
~~~

- 영문 소문자와 숫자만 쓰고 단어는 하이픈(`-`)으로 구분한다.
- 이슈 번호를 반드시 넣는다. 한 브랜치에서는 한 이슈만 다룬다.
- `main` 외의 장기 브랜치(`develop`, `release` 등)는 두지 않는다.

| type | 용도 | 예시 |
| --- | --- | --- |
| `feat` | 신규 기능 | `feat/12-ticket-booking` |
| `fix` | 버그 수정 | `fix/15-duplicate-ticket` |
| `refactor` | 동작을 바꾸지 않는 구조 개선 | `refactor/18-booking-service` |
| `perf` | 성능 개선 | `perf/21-ticket-inventory` |
| `docs` | 문서 작성과 수정 | `docs/2-domain-glossary` |
| `test` | 테스트 추가와 수정 | `test/23-booking-concurrency` |
| `chore` | 의존성, 빌드, 개발 환경 설정 | `chore/25-update-dependencies` |
| `ci` | GitHub Actions 등 CI/CD 구성 | `ci/27-deploy-api` |
| `infra` | Compose, Docker, Terraform 등 인프라 구성 | `infra/30-ecs-cluster` |
| `hotfix` | 운영 환경 긴급 수정 | `hotfix/32-checkin-failure` |

## 커밋 메시지

[Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/) 형식을 따르고 요약과 본문은 한국어로 쓴다.

~~~text
type(scope): 요약

본문(선택)
~~~

- `type`은 브랜치 타입과 같다. `hotfix` 브랜치의 커밋은 `fix`를 쓴다.
- `scope`는 아래 표에서 변경의 중심이 되는 영역 하나를 고른다. 문서 변경은 `docs` 타입에 문서가 다루는 영역을 scope로 쓴다.
- 요약은 마침표 없이 50자 안팎의 명사형으로 끝낸다.
- 본문에는 변경 이유와 영향을 적는다. diff로 알 수 있는 변경 목록은 반복하지 않는다.
- OpenAPI 계약이나 DB 스키마를 호환되지 않게 바꾸면 `type(scope)!:`로 표시하고 본문에 `BREAKING CHANGE:`를 적는다.

| scope | 영역 |
| --- | --- |
| `api` | API 서버 공통과 OpenAPI 계약 (apps/api, packages/api-client) |
| `web` | 관객 웹 (apps/web) |
| `studio` | 운영진 스튜디오 (apps/studio) |
| `ui` | 공통 UI (packages/ui) |
| `db` | Drizzle 스키마와 마이그레이션 |
| `infra` | Compose, Docker, Terraform |
| `repo` | 워크스페이스, 공통 설정, 협업 규칙 |
| `domain` | 여러 기능에 걸친 도메인 모델, 용어, 요구사항 |
| `auth` | 계정, 구성원과 공연별 권한 |
| `club` | 동아리와 아티스트 |
| `show` | 공연, 큐시트, 공연 페이지 |
| `booking` | 예매 |
| `ticket` | 티켓 발급, 조회, 취소 |
| `checkin` | QR 검표, 현장 발급, 입장 기록 |
| `live` | 실시간 큐시트와 공연 진행 |
| `notification` | 알림과 발송 대기 이벤트 |
| `stats` | 발급·입장 통계와 출연자 링크 유입 |

기능 영역의 scope는 NestJS 모듈 이름과 같다. 표에 없는 영역은 [도메인 용어 사전](docs/domain/glossary.md#영역-이름)에 영문 이름을 먼저 정한 뒤 추가한다.

~~~text
feat(booking): 선착순 예매 기능 구현
feat(ticket): QR 티켓 발급 기능 추가
fix(checkin): 동일 티켓 중복 입장 방지
perf(booking): 조건부 UPDATE로 재고 차감 성능 개선
refactor(api): 공연 도메인 모듈 분리
test(booking): 동시 예매 요청 정합성 테스트 추가
docs(db): 공연 및 예매 도메인 ERD 작성
infra(api): ECS 서비스와 ALB 구성
ci(api): 백엔드 테스트 워크플로 추가
chore(repo): 의존성 버전 갱신
~~~

## 이슈

- 제목은 `[Type] 작업 내용` 형식이다. Type은 브랜치 타입에 맞춰 `Feat`, `Fix`, `Refactor`, `Perf`, `Docs`, `Test`, `Chore`, `CI`, `Infra`, `Hotfix` 중 하나를 쓴다.
- 본문은 [이슈 템플릿](.github/ISSUE_TEMPLATE/task.md)을 채운다. 완료 조건은 확인할 수 있는 체크리스트로 쓴다.
- 해당 마일스톤을 지정한다. 작업 중 범위가 바뀌면 본문을 고치고 이유를 댓글로 남긴다.

~~~text
[Docs] 도메인 모델링 및 비즈니스 규칙 정의
[Feat] 공연 개설 및 수정 기능 구현
[Perf] 티켓 예매 동시성 제어 방식 비교
~~~

## Pull Request

- 제목은 커밋 메시지와 같은 `type(scope): 요약` 형식이다. Squash and Merge에서는 PR 제목이 `main`의 커밋 메시지가 되므로 `main` 이력도 Conventional Commits로 유지된다.
- 이슈 번호는 브랜치 이름과 본문의 `Closes #N`으로 연결한다. 병합 커밋에는 GitHub가 PR 번호를 붙인다.
- 한 PR은 한 이슈를 닫는다. 검토하기 어려울 만큼 커지면 이슈를 나눈다. 작업 중인 PR은 Draft로 연다.

~~~text
PR 제목    docs(repo): 개발 컨벤션과 협업 규칙 정의
병합 커밋  docs(repo): 개발 컨벤션과 협업 규칙 정의 (#9)
~~~

본문은 [PR 템플릿](.github/PULL_REQUEST_TEMPLATE.md)을 따른다.

| 섹션 | 내용 |
| --- | --- |
| 관련 이슈 | `Closes #N` |
| 작업 배경 | 해결하려는 문제와 이유 |
| 변경 사항 | 주요 변경 목록 |
| 기술적 의사결정 | 선택한 설계, 검토한 대안, 관련 ADR |
| 테스트 | 실행한 명령과 결과. 실행하지 않은 검사는 이유와 함께 따로 적는다 |
| 남은 작업과 주의점 | 배포 시 주의점, 후속 이슈 |
| 참고 자료 | 설계 문서, 측정 기록 |

## 의존성 업데이트와 보안 검사

Dependabot은 매주 월요일 npm과 GitHub Actions 업데이트를 묶음 PR로 연다. npm은 minor·patch 한 개와 major 한 개, Actions는 한 개다. PR마다 Codex 리뷰가 돌기 때문에 PR 수를 줄였다. 보안 업데이트는 일정과 상관없이 바로 열린다.

- Dependabot PR은 이 문서의 형식에서 예외로 둔다. 브랜치가 `dependabot/...`이고, 제목이 영어이며, 연결된 이슈가 없다. 제목이 `chore(deps): ...`나 `ci(deps): ...`로 시작하므로 `main` 이력은 Conventional Commits 형식을 유지한다.
- 병합 전에 CI가 통과했는지 본다. major 업데이트는 릴리스 노트에서 호환되지 않는 변경을 확인한다. 병합은 다른 PR과 같이 사람이 Squash and Merge로 한다.
- pnpm은 배포된 지 하루가 지나지 않은 버전을 설치하지 않는다(`pnpm-workspace.yaml`의 `minimumReleaseAge`). 탈취된 npm 패키지는 대개 몇 시간 안에 발견되어 내려가기 때문이다. 급한 보안 수정 버전이 이 규칙에 막히면 그 패키지만 `minimumReleaseAgeExclude`에 잠시 넣는다.

| 검사 | 언제 | 하는 일 |
| --- | --- | --- |
| CI `verify` | 모든 push와 PR | 필수 검사. lint, 타입, 테스트, DB, 빌드, e2e |
| CodeQL | PR, `main` push, 매주 | TypeScript와 워크플로의 취약한 코드를 찾는다(`security-extended`) |
| Dependency review | PR | 알려진 취약점(moderate 이상)이 있는 의존성을 더하면 실패한다 |
| zizmor | PR, `main` push | 워크플로의 명령 주입, 과한 권한, 고정되지 않은 Action을 찾는다 |
| OpenSSF Scorecard | `main` push, 매주, 브랜치 보호 변경 | 저장소 보안 관행을 점수로 매긴다. 결과는 README 배지에 나온다 |
| Secret scanning, push protection, GitGuardian | push와 PR | 비밀값이 든 push를 막는다 |

CodeQL, zizmor, Scorecard의 결과는 Security 탭의 code scanning에 남는다.

워크플로를 고칠 때는 다음을 지킨다.

- Action은 커밋 SHA로 고정하고 버전을 주석으로 단다. 예: `uses: actions/checkout@<sha>  # v4.4.0`. 업데이트는 Dependabot이 맡는다.
- 맨 위에서 `permissions`를 닫고, job마다 필요한 권한만 연다.
- `actions/checkout`에는 `persist-credentials: false`를 둔다.

## main 보호 규칙

| 항목 | 설정 |
| --- | --- |
| 직접 푸시 | 금지, 관리자 포함 |
| PR | 필수 |
| CI `verify` 통과 | 필수, 최신 `main`을 반영한 브랜치 기준 |
| 리뷰 승인 | 0명. 협업자가 생기면 1명 이상으로 올린다 |
| 리뷰 대화 | 모두 해결해야 병합 |
| 병합 방식 | Squash and Merge만 허용 |
| 이력 | 선형 이력 유지 |
| 강제 푸시와 브랜치 삭제 | 금지 |
| 병합 후 작업 브랜치 | 자동 삭제 |

긴급 수정도 `hotfix/{issue-number}-{description}` 브랜치와 PR을 거친다.

## 릴리스

마일스톤이 끝나면 `main`에 [Semantic Versioning](https://semver.org/lang/ko/) 태그(`v0.1.0` 등)와 GitHub Release를 만든다. 1.0.0 전에는 마일스톤마다 MINOR를, hotfix마다 PATCH를 올린다. 진행 중인 작업은 [마일스톤](https://github.com/sumin0218/stage/milestones)에서 확인한다.
