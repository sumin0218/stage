import 'reflect-metadata';
import type { NestApplicationOptions, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { ProblemFilter } from './common/problem.filter.js';
import { readConfig } from './config.js';
import { acceptImageBodies } from './storage/image-body.js';

// Tests pass their own root module to get the same adapter, filter and settings as the real app.
export async function createApp(rootModule: Type = AppModule, options: NestApplicationOptions = {}) {
  const { TRUST_PROXY } = readConfig();
  const app = await NestFactory.create<NestFastifyApplication>(
    rootModule,
    new FastifyAdapter({ trustProxy: TRUST_PROXY ?? false }),
    { abortOnError: false, ...options },
  );
  app.useGlobalFilters(new ProblemFilter());
  acceptImageBodies(app.getHttpAdapter().getInstance());
  return app;
}
