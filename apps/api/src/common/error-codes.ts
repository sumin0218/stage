// Error codes, their HTTP status and title (docs/architecture/api.md, 오류 코드).
// The list must match ErrorCode in docs/architecture/openapi.yaml and the status column of api.md;
// test/problem.test.ts checks both. Screens branch on the code, never on the title.

export const errorCatalog = {
  // 공통
  VALIDATION_FAILED: { status: 400, title: '요청 형식이 맞지 않습니다.' },
  UNAUTHENTICATED: { status: 401, title: '로그인이나 이메일 인증이 필요합니다.' },
  INVALID_CREDENTIALS: { status: 401, title: '이메일이나 비밀번호가 맞지 않습니다.' },
  FORBIDDEN: { status: 403, title: '이 작업을 할 권한이 없습니다.' },
  NOT_FOUND: { status: 404, title: '찾는 대상이 없습니다.' },
  REFERENCE_NOT_FOUND: { status: 422, title: '요청이 가리키는 대상이 없습니다.' },
  ALREADY_EXISTS: { status: 409, title: '이미 있는 값입니다.' },
  RATE_LIMITED: { status: 429, title: '요청이 너무 잦습니다. 잠시 뒤 다시 시도해 주세요.' },
  INTERNAL_ERROR: { status: 500, title: '서버에서 오류가 났습니다.' },
  SERVICE_UNAVAILABLE: { status: 503, title: '지금은 요청을 처리할 수 없습니다.' },

  // 계정과 동아리
  EMAIL_ALREADY_REGISTERED: { status: 409, title: '이미 계정이 있는 이메일입니다.' },
  VERIFICATION_CODE_MISMATCH: { status: 422, title: '인증 코드가 맞지 않습니다.' },
  VERIFICATION_EXPIRED: { status: 410, title: '이 인증 코드는 더 쓸 수 없습니다. 새 코드를 요청해 주세요.' },
  ACCOUNT_NOT_FOUND: { status: 422, title: '계정이 없는 이메일입니다.' },
  NOT_CLUB_MEMBER: { status: 422, title: '동아리 구성원이 아닌 계정입니다.' },
  TARGET_IS_PRESIDENT: { status: 409, title: '대표는 해제하거나 방출할 수 없습니다. 대표는 넘기기로만 바뀝니다.' },
  TARGET_IS_OFFICER: { status: 409, title: '임원진은 방출할 수 없습니다. 먼저 부원으로 해제해 주세요.' },
  TARGET_NOT_OFFICER: { status: 409, title: '대표는 임원진에게만 넘길 수 있습니다.' },
  TARGET_IS_LEAD: { status: 409, title: '공연 대표는 방출할 수 없습니다. 먼저 공연 대표를 바꿔 주세요.' },
  PRESIDENT_CANNOT_LEAVE: { status: 409, title: '대표는 동아리를 나갈 수 없습니다. 먼저 대표를 넘겨 주세요.' },
  LEAD_CANNOT_LEAVE: { status: 409, title: '공연 대표인 공연이 있어 나갈 수 없습니다. 먼저 공연 대표를 바꿔 주세요.' },
  OFFICER_IS_STAFF: { status: 409, title: '임원진은 모든 공연의 스태프라서 스태프에서 뺄 수 없습니다.' },
  ARTIST_IN_USE: { status: 409, title: '공연 기록이 남은 아티스트는 삭제할 수 없습니다.' },
  ARTIST_LINKED: { status: 403, title: '계정에 연결한 프로필의 소개와 공개 동의는 연결된 부원이 정합니다.' },
  NOT_SCHOOL_EMAIL: { status: 422, title: '.ac.kr로 끝나는 학교 메일만 쓸 수 있습니다.' },
  APPLICATION_PENDING: { status: 409, title: '결정을 기다리는 동아리 등록 신청이 있습니다.' },
  APPLICATION_DECIDED: { status: 409, title: '이미 결정한 동아리 등록 신청입니다.' },
  APPLICATION_NOT_REJECTED: { status: 409, title: '반려된 동아리 등록 신청만 고쳐 다시 신청할 수 있습니다.' },
  JOIN_LINK_DISABLED: { status: 410, title: '꺼진 가입 링크입니다.' },

  // 공연과 큐시트
  INVALID_SHOW_STATUS: { status: 409, title: '지금 공연 상태에서는 할 수 없습니다.' },
  PUBLISH_REQUIREMENTS_MISSING: { status: 422, title: '공개 조건을 채워야 합니다.' },
  TICKETING_MODE_LOCKED: { status: 409, title: '공개한 뒤에는 예매 방식을 바꿀 수 없습니다.' },
  TICKETING_DISABLED: { status: 409, title: '예매가 없는 공연입니다.' },
  CUE_SHEET_VERSION_CONFLICT: { status: 409, title: '다른 사람이 먼저 큐시트를 저장했습니다.' },
  SEGMENT_ORDER_LOCKED: { status: 409, title: '공연을 시작한 뒤에는 무대 순서를 바꾸거나 시작한 무대를 지울 수 없습니다.' },
  PERFORMER_NOT_FOUND: { status: 404, title: '이 공연에 출연하지 않는 아티스트입니다.' },

  // 이미지
  IMAGE_TOO_LARGE: { status: 413, title: '이미지는 10MB까지 올릴 수 있습니다.' },
  IMAGE_TYPE_UNSUPPORTED: { status: 415, title: 'JPG, PNG, WebP 이미지만 올릴 수 있습니다.' },
  IMAGE_INVALID: { status: 422, title: '이미지를 읽을 수 없습니다.' },
  SHOW_PHOTO_LIMIT_REACHED: { status: 422, title: '공연 대표 사진은 8장까지 올릴 수 있습니다.' },

  // 실시간 진행
  NOT_NEXT_SEGMENT: { status: 409, title: '다음 무대만 시작하거나 생략할 수 있습니다.' },
  LIVE_STATE_CONFLICT: { status: 409, title: '그 사이 진행 상태가 바뀌었습니다.' },
  SEGMENT_NOT_LIVE: { status: 409, title: '공연 중인 무대가 아닙니다.' },
  LIVE_SEGMENT_EXISTS: { status: 409, title: '공연 중인 무대를 먼저 종료해 주세요.' },
  CORRECTION_NOT_ALLOWED: { status: 409, title: '아직 정정하지 않은 가장 최근 기록부터 정정해 주세요.' },
  CORRECTION_TIME_INVALID: { status: 422, title: '고친 시각이 앞뒤 기록과 맞지 않습니다.' },

  // 예매·티켓
  INVENTORY_NOT_CONFIGURED: { status: 409, title: '티켓 배정을 먼저 설정해 주세요.' },
  CAPACITY_EXCEEDED: { status: 422, title: '배정량 합이 정원을 넘습니다.' },
  INVITE_QUOTA_OVER_ALLOCATION: { status: 422, title: '초대 한도 합이 출연자 초대 배정량을 넘습니다.' },
  ALLOCATION_BELOW_USAGE: { status: 409, title: '발급했거나 확보한 수보다 적게 줄일 수 없습니다.' },
  INSUFFICIENT_REMAINING: { status: 409, title: '남은 수량이 모자랍니다.' },
  INVITE_QUOTA_EXCEEDED: { status: 409, title: '출연자의 초대 한도를 넘습니다.' },
  BOOKING_NOT_OPEN: { status: 409, title: '아직 예매를 받지 않습니다.' },
  SOLD_OUT: { status: 409, title: '매진되었습니다.' },
  IDEMPOTENCY_KEY_REUSED: { status: 422, title: '같은 요청 키로 다른 요청을 보냈습니다.' },
  INVITE_LINK_UNAVAILABLE: { status: 410, title: '쓸 수 없는 초대 링크입니다.' },

  // 검표와 티켓 상태
  ALREADY_CHECKED_IN: { status: 409, title: '이미 입장한 티켓입니다.' },
  TICKET_CANCELED: { status: 409, title: '취소된 티켓입니다.' },
  TICKET_WRONG_SHOW: { status: 409, title: '다른 공연의 티켓입니다.' },
  TICKET_NOT_FOUND: { status: 404, title: '티켓을 찾을 수 없습니다.' },
} as const satisfies Record<string, { status: number; title: string }>;

export type ErrorCode = keyof typeof errorCatalog;
