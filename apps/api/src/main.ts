import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module.js';
import { APP_OPTIONS, configureApp, setupSwagger } from './app.setup.js';
import { AppConfig } from './config/app.config.js';

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS);
    configureApp(app);
    setupSwagger(app);
    await app.listen(app.get(AppConfig).port);
}

await bootstrap();
