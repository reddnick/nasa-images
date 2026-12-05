import { Module } from '@nestjs/common';

import { AppConfig } from '../../config/app.config.js';
import { AuthModule } from '../auth/index.js';

import { SyncPushLimiter } from './sync-push-limiter.js';
import { DEFAULT_SYNC_DATA_VERSIONS, SYNC_DATA_VERSIONS, SYNC_PUSH_LIMIT } from './sync.constants.js';
import { SyncController } from './sync.controller.js';
import { SyncRepository } from './sync.repository.js';
import { SyncService } from './sync.service.js';

@Module({
    // AuthModule exports the session guard and what it needs.
    imports: [AuthModule],
    controllers: [SyncController],
    providers: [
        { provide: SYNC_DATA_VERSIONS, useValue: DEFAULT_SYNC_DATA_VERSIONS },
        {
            provide: SYNC_PUSH_LIMIT,
            useFactory: (config: AppConfig) => config.syncPushesPerMinute,
            inject: [AppConfig],
        },
        SyncPushLimiter,
        SyncRepository,
        SyncService,
    ],
})
export class SyncModule {}
