import tseslint from 'typescript-eslint';
import { contextBoundaries } from './eslint/context-boundaries.mjs';

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    plugins: { stage: { rules: { 'context-boundaries': contextBoundaries } } },
    rules: { 'stage/context-boundaries': 'error' },
  },
  {
    // Rules and calculations in domain/ are unit-tested without a database or Nest.
    files: ['src/**/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['@nestjs/*', 'drizzle-orm', 'drizzle-orm/*', 'pg', 'fastify'],
          message: 'domain/ holds rules and calculations only. Keep Nest, Drizzle and the database out of it.',
        }],
      }],
    },
  },
);
