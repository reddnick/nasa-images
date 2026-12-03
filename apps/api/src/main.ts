import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './config/app.config.js';
import { sessionCookieName } from './modules/auth/index.js';

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create<NestExpressApplication>(AppModule);
    configureApp(app);
    const config = app.get(AppConfig);

    const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder()
            .setTitle('NASA image search — accounts API')
            .setDescription('Accounts, sessions and (later) per-user sync. Envelope: `{ data }` / `{ error }`.')
            .setVersion('1')
            .addCookieAuth(sessionCookieName(config.isSessionCookieSecure))
            .build(),
    );
    SwaggerModule.setup('docs', app, document);

    await app.listen(config.port);
}

await bootstrap();
