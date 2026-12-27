import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error.js';
import { ALLOW_ANONYMOUS, setSignedInAccount } from '../common/current-account.js';
import { SessionService } from './session.service.js';

const bearer = /^Bearer[ \t]+(\S+)[ \t]*$/i;

// Every /studio and /admin route needs a session token unless it is marked @AllowAnonymous()
// (docs/architecture/api.md, 인증과 권한). The admin routes then check the STAGE admin role themselves. Registered for the whole app as APP_GUARD by AuthModule,
// so a new studio route cannot be left open by forgetting to add a guard.
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!needsSession(request.routeOptions?.url)) return true;
    const anonymous = this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_ANONYMOUS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (anonymous) return true;

    // authenticate() rejects a missing or malformed token itself, so every request takes the same path.
    const account = await this.sessions.authenticate(bearer.exec(request.headers.authorization ?? '')?.[1]);
    if (!account) throw new AppError('UNAUTHENTICATED');
    setSignedInAccount(request, account);
    return true;
  }
}

const sessionPrefixes = ['/studio', '/admin'];

export function needsSession(url: string | undefined): boolean {
  if (url === undefined) return false;
  return sessionPrefixes.some((prefix) => url === prefix || url.startsWith(`${prefix}/`));
}
