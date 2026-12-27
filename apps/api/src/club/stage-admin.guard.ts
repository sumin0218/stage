import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { signedInAccountOf } from '../common/current-account.js';

// Put on every admin controller (docs/architecture/contexts.md, 호출 규칙과 모듈 구조 초안). It runs
// after the app-wide session guard, reads the STAGE admin role from the database on every request and
// answers 403 before the route looks at its target, so a non-admin cannot tell which ids exist (D14).
@Injectable()
export class StageAdminGuard implements CanActivate {
  constructor(@Inject(AuthFacade) private readonly auth: AuthFacade) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const account = signedInAccountOf(context.switchToHttp().getRequest<object>());
    if (!account) throw new AppError('UNAUTHENTICATED');
    await this.auth.requireStageAdmin(account.accountId);
    return true;
  }
}
