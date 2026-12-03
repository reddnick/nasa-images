import { Module } from '@nestjs/common';

import { ClockModule } from './common/clock/clock.js';
import { AppConfigModule } from './config/app.config.js';

@Module({
    imports: [AppConfigModule, ClockModule],
})
export class AppModule {}
