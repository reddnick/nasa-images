import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';

import { AppConfig } from '../config/app.config.js';

import { type AppDatabase, DATABASE, openDatabase } from './database.js';

@Global()
@Module({
    providers: [
        {
            provide: DATABASE,
            inject: [AppConfig],
            useFactory: (config: AppConfig): Promise<AppDatabase> =>
                openDatabase(config.databaseUrl, {
                    ...(config.databaseAuthToken === undefined ? {} : { authToken: config.databaseAuthToken }),
                    timeoutMs: config.databaseTimeoutMs,
                }),
        },
    ],
    exports: [DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
    private readonly logger = new Logger(DatabaseModule.name);

    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    onApplicationShutdown(): void {
        if (this.db.$client.closed) return;
        this.db.$client.close();
        this.logger.log('Database closed');
    }
}
