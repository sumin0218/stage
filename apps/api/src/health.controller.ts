import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { DatabaseService } from './database/database.service.js';

// Health paths answer with Up and Down (openapi.yaml), not with a problem.
@Controller()
export class HealthController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  @Get('actuator/health')
  health() {
    return { status: 'UP' };
  }

  @Get('readyz')
  async ready(@Res({ passthrough: true }) reply: FastifyReply) {
    if (!(await this.database.isReady())) {
      void reply.status(503);
      return { status: 'DOWN' };
    }
    return { status: 'UP' };
  }
}
