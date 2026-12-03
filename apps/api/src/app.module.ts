import { Module } from '@nestjs/common';

import { ClockModule } from './common/clock/clock.js';
import { AppConfigModule } from './config/app.config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './modules/health/index.js';

@Module({
    imports: [AppConfigModule, ClockModule, DatabaseModule, HealthModule],
})
export class AppModule {}
