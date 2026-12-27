// What the join page and its action say when a link cannot be used (UC-29). Picked by the API's code.
export const linkOff = "꺼진 가입 링크예요. 임원진에게 새 링크를 받아 주세요.";
export const linkUnknown = "가입 링크를 찾을 수 없어요. 주소를 다시 확인해 주세요.";

// A token is 32 random bytes in base64url. Anything else is no link, so it is not sent to the API.
export const tokenShape = /^[A-Za-z0-9_-]{43}$/;
