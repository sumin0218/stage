---
name: codex-triage
description: STAGE PR에 달린 Codex(chatgpt-codex-connector) 리뷰를 확인하고 처리하는 순서. P0–P3 배지가 붙은 Codex 지적 스레드가 있을 때, CI는 통과했는데 병합이 BLOCKED일 때, Codex가 usage limits로 리뷰에 실패했을 때 사용한다. "Codex 리뷰 봐줘", "코덱스 지적 고쳐", "리뷰 다시 돌려", "P2 스레드 처리해" 같은 요청에도 쓴다. PR을 열고 CI를 기다린 뒤 마무리 점검으로도 쓴다.
---

# Codex 리뷰 처리

main 보호 규칙상 리뷰 대화가 모두 해결돼야 병합된다. Codex는 PR을 열 때와 `@codex review` 요청을 받을 때만 리뷰한다. 사용량 한도에 걸리면 지적 없이 실패한다. 그래서 먼저 상태를 보고, 지적마다 사실인지 확인한 뒤 처리한다.

## 1. 상태 보기

```bash
node .claude/skills/codex-triage/scripts/codex-status.mjs 62    # 번호를 빼면 모든 PR
node .claude/skills/codex-triage/scripts/codex-status.mjs --all 17   # 해결한 스레드도 본다
```

출력 한 줄은 `#번호 상태 병합상태 review=… reviewed=… head=… unresolved=…` 형식이다.

| 보이는 것 | 뜻과 할 일 |
| --- | --- |
| `review=failed (usage limits)` 또는 `review=failed` | 리뷰가 실패했다. `gh pr comment N --body "@codex review"`로 다시 요청한다. 닫힌 PR에도 요청할 수 있고, 이때 Codex는 병합된 커밋을 리뷰한다. |
| `review=none` | Codex가 아직 리뷰하지 않았다. 몇 분 기다리거나 다시 요청한다. |
| 열린 PR에서 `reviewed`와 `head`가 다름 | 지적을 반영한 뒤의 커밋은 리뷰되지 않았다. 변경이 크면 다시 요청한다. |
| `unresolved=N` | 아래 2–3단계로 처리할 스레드다. |

다시 요청하면 Codex는 요청 댓글에 👀 반응을 단다. 리뷰가 끝나면 요약 댓글이 갱신되고, 지적이 없으면 "Didn't find any major issues" 댓글이 달린다. 기다릴 때는 짧은 간격으로 계속 묻지 말고 1분 간격으로 백그라운드에서 확인한다.

## 2. 지적마다 판단하기

배지(P0 즉시, P1 급함, P2 보통, P3 사소)는 우선순위일 뿐이다. 고칠지 말지는 재현해 보고 정한다.

1. 지적 본문, 가리키는 줄, 본문에 링크된 AGENTS.md 줄을 읽는다.
2. 확인한다.
   - 코드 지적: 실제 어댑터에서 `app.inject` 테스트나 짧은 스크립트로 재현한다.
   - 문서 지적: 규칙 표와 흐름을 따라가며 모순이 있는지 본다.
3. 결론은 셋 중 하나다.
   - **맞다.** 같은 PR에서 고치고, 재현한 경우를 테스트로 남긴다.
   - **주장은 틀렸지만 빈틈은 있다.** 빈틈만 고치고, 주장이 틀린 근거를 답글에 적는다. 예를 들어 #62의 413·415는 실제로는 400이었지만, 프레임워크 내부 동작에 기대고 있었고 테스트가 없었다.
   - **틀렸거나, 범위 밖이거나, 문서의 결정과 부딪친다.** 코드는 바꾸지 않는다. 재현 결과, 파일:줄, ADR 같은 근거를 답한다. 범위 밖이면 이슈를 만들어 링크한다.

정합성(정원, 검표, 큐시트 순서)과 개인정보에 관한 지적은 P2 이하라도 넘기지 않는다. STAGE에서 사고가 나는 곳이 여기다.

## 3. 고치고, 답하고, resolve하기

1. 고칠 것이 있으면 커밋한다. 코드는 `fix(scope): …`, 문서는 `docs(scope): …`로 쓴다. 이어서 `pnpm check`를 실행하고 푸시한다.
2. 스레드에 한국어로 답한다. 무엇을 어떻게 확인했는지, 어느 커밋에서 무엇을 바꿨는지 적는다. 바꾸지 않았다면 그 근거를 적는다.

   ```bash
   gh api graphql -f query='mutation($id:ID!,$body:String!){ addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id, body:$body}) { comment { url } } }' \
     -f id=PRRT_… -f body="…"
   gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}) { thread { isResolved } } }' -f id=PRRT_…
   ```

   스레드 ID(`PRRT_…`)는 1단계 출력의 `thread=` 값이다.
3. PR 본문의 테스트 절에 반영 내용과 커밋을 더한다. 본문은 `gh pr view N --json body -q .body`로 받아 고친 뒤 `gh pr edit N --body-file`로 올린다.
4. 1단계 스크립트를 다시 실행한다. `unresolved=0`이고 CI가 통과했는지 확인한다.

## 4. 마무리

처리 결과를 사용자에게 알린다. 스레드마다 받아들였는지, 일부만 받아들였는지, 반박했는지와 그 근거를 적는다. 병합은 사용자가 요청한 뒤에만 한다.
