import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';

import { AppConfig } from '../config/app.config.js';

import { type AppDatabase, DATABASE, openDatabase } from './database.js';

@Global()
@Module({
    providers: [
        {
            provide: DATABASE,
            inject: [AppConfig],
            useFactory: (config: AppConfig): AppDatabase => openDatabase(config.databaseUrl),
        },
    ],
    exports: [DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
    private readonly logger = new Logger(DatabaseModule.name);

    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    onApplicationShutdown(): void {
        if (!this.db.$client.open) return;
        this.db.$client.close();
        this.logger.log('Database closed');
    }
}
