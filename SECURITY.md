# 보안 정책

To report a vulnerability, use GitHub private vulnerability reporting (Security → Report a vulnerability). Please do not open a public issue.

## 지원 범위

STAGE는 1.0.0 전 개발 단계다. 보안 수정은 `main`에만 반영한다.

## 취약점 신고

- 공개 이슈, PR, 토론에는 올리지 않는다.
- 저장소의 Security 탭에서 "Report a vulnerability"(비공개 취약점 신고)를 연다. 신고는 관리자와 신고자만 볼 수 있다.
- 신고에는 영향을 받는 경로나 파일, 재현 방법, 예상되는 영향을 적는다.
- 실제 관객 정보, 티켓 QR, 비밀값은 신고에 붙이지 않는다. 재현에 값이 필요하면 직접 만든 테스트 값을 쓴다.

## 처리 방식

- 신고를 확인하면 GitHub 보안 권고(Security Advisory) 초안에서 신고자와 수정 방법, 공개 시점을 정한다.
- 수정이 `main`에 병합되면 권고를 공개하고, 원하면 신고자를 기여자로 적는다.

## 특히 확인하고 싶은 곳

- 공연별 권한 우회: 다른 공연의 운영 API를 부르거나, 역할 없이 진행·검표하는 경우
- 관객 응답에 인증 이메일, 운영진 메모, 다른 관객의 티켓이 섞이는 경우
- 티켓 QR 토큰, 초대 링크 토큰, 인증 코드, 세션 토큰을 추측하거나 다시 쓸 수 있는 경우
- 정원보다 많은 티켓이 발급되거나, 같은 티켓으로 두 번 입장하는 경우

대량 요청으로 서비스를 멈추게 하는 시험과 다른 사람의 계정을 노린 시험은 하지 않는다.

## 자동 점검

CodeQL, Dependabot, dependency review, zizmor, OpenSSF Scorecard, secret scanning을 쓴다. 언제 무엇을 검사하는지는 [기여 가이드](CONTRIBUTING.md#의존성-업데이트와-보안-검사)에 있다.
