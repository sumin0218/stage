import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';

// The account whose session token the studio request carried. The session guard in auth sets it;
// controllers in any context read it with @CurrentAccount(). Roles are not part of it: they are
// checked against the database on every request (docs/architecture/api.md, 공연별 권한).
export interface SignedInAccount {
  accountId: string;
  email: string;
  name: string;
  sessionId: string;
}

const signedIn = new WeakMap<object, SignedInAccount>();

export function setSignedInAccount(request: object, account: SignedInAccount) {
  signedIn.set(request, account);
}

export const CurrentAccount = createParamDecorator((_data: unknown, context: ExecutionContext): SignedInAccount => {
  const account = signedIn.get(context.switchToHttp().getRequest<object>());
  if (!account) throw new Error('@CurrentAccount() needs a /studio route that requires a session');
  return account;
});

// Marks a /studio route that needs no session: account verification, sign-up and login
// (docs/architecture/api.md, 운영 API). Every other /studio route answers 401 without one.
export const ALLOW_ANONYMOUS = 'stage:allow-anonymous';
export const AllowAnonymous = () => SetMetadata(ALLOW_ANONYMOUS, true);
