import { Module } from '@nestjs/common';

import { ClockModule } from './common/clock/clock.js';
import { AppConfigModule } from './config/app.config.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './modules/auth/index.js';
import { HealthModule } from './modules/health/index.js';
import { ImageAssetsModule } from './modules/image-assets/index.js';
import { SyncModule } from './modules/sync/index.js';

@Module({
    imports: [AppConfigModule, ClockModule, DatabaseModule, HealthModule, AuthModule, SyncModule, ImageAssetsModule],
})
export class AppModule {}
