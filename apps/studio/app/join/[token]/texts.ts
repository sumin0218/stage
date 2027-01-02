// What the join pages and their actions say when a link cannot be used (UC-29, S101). Picked by the
// API's code. The API does not say whose link was turned off, so the page names no club.
export const unusable = {
  off: { title: "사용이 끝난 링크입니다", text: "동아리 임원진에게 새 가입 링크를 요청하세요." },
  unknown: { title: "찾을 수 없는 링크입니다", text: "받은 가입 주소를 다시 확인하세요." },
  down: { title: "링크를 확인하지 못했습니다", text: "잠시 뒤 다시 시도해 주세요." },
} as const;

export type Unusable = keyof typeof unusable;

// A token is 32 random bytes in base64url. Anything else is no link, so it is not sent to the API.
export const tokenShape = /^[A-Za-z0-9_-]{43}$/;
