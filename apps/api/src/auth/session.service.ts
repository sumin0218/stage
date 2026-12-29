import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import type { SignedInAccount } from '../common/current-account.js';
import { TransactionService } from '../database/transaction.service.js';
import { AccountRepository, type AccountSummary } from './account.repository.js';
import { needsTouch, sessionEndsAt } from './domain/limits.js';
import { LoginThrottle } from './domain/login-throttle.js';
import { decoyPasswordHash, newSessionToken, slowHashMatches, tokenHash } from './secrets.js';
import { SessionRepository } from './session.repository.js';

export interface OpenedSession {
  sessionToken: string;
  expiresAt: Date;
  account: AccountSummary;
  // The account photo's object key; a new account has none.
  photoKey: string | null;
}

const sessionToken = /^[A-Za-z0-9_-]{43}$/;

// Login, the session check on every studio request, and logout (docs/architecture/api.md, 운영진 로그인).
@Injectable()
export class SessionService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(SessionRepository) private readonly sessions: SessionRepository,
    @Inject(LoginThrottle) private readonly throttle: LoginThrottle,
  ) {}

  // client is the address the request came from, as Fastify reads it with TRUST_PROXY.
  async login(email: string, password: string, client: string): Promise<OpenedSession> {
    const wait = this.throttle.take(email, client);
    if (wait > 0) throw new AppError('RATE_LIMITED', {}, { retryAfter: wait });

    const account = await this.accounts.findForLogin(email);
    // An email without an account is checked against a decoy hash, so it takes as long as a wrong
    // password and the response time does not tell which emails have accounts.
    const matches = await slowHashMatches(account?.passwordHash ?? (await decoyPasswordHash()), password);
    if (!account || !matches) throw new AppError('INVALID_CREDENTIALS');
    this.throttle.succeeded(email, client);

    const summary = { accountId: account.accountId, email: account.email, name: account.name };
    return this.transactions.run(async () => {
      await this.sessions.removeEnded(summary.accountId);
      return this.open(summary, account.photoKey);
    });
  }

  // Starts a session for an account that just signed up or logged in. Joins the caller's transaction.
  async open(account: AccountSummary, photoKey: string | null = null): Promise<OpenedSession> {
    const token = newSessionToken();
    const stored = await this.sessions.create(account.accountId, tokenHash(token));
    return { sessionToken: token, expiresAt: sessionEndsAt(stored.lastUsedAt, stored.expiresAt), account, photoKey };
  }

  // The account behind a session token, or nothing if the token is missing, malformed, unknown or ended.
  async authenticate(token: string | undefined): Promise<SignedInAccount | undefined> {
    if (token === undefined || !sessionToken.test(token)) return undefined;
    const found = await this.sessions.findActive(tokenHash(token));
    if (!found) return undefined;
    if (needsTouch(found.lastUsedAt, found.now)) await this.sessions.touch(found.sessionId);
    return { ...found.account, sessionId: found.sessionId };
  }

  async logout(account: SignedInAccount) {
    await this.sessions.remove(account.sessionId);
  }
}
