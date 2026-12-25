import { createApp } from './app.js';
import { readConfig } from './config.js';

async function bootstrap() {
  const { PORT, HOST } = readConfig();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(PORT, HOST);
}

bootstrap().catch(error => {
  console.error(error instanceof Error ? error.message : 'Startup failed');
  process.exitCode = 1;
});
