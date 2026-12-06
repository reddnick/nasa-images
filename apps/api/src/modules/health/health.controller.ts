import { Controller, Get, Inject } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';

import { ApiDataResponse } from '../../common/openapi/api-responses.decorators.js';
import { type AppDatabase, boundedQuery, DATABASE } from '../../database/database.js';

/** A stuck database reads as unhealthy within this long, whatever DATABASE_TIMEOUT_MS is (review of chore/deploy). */
const HEALTH_QUERY_TIMEOUT_MS = 5000;

export class HealthView {
    @ApiProperty({ enum: ['ok'] }) readonly status = 'ok';
}

@ApiTags('health')
@Controller('health')
export class HealthController {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    /**
     * Answers once the database answers, within a few seconds: a stuck database is `503
     * database.unavailable` (and a fresh client), any other failure a 500 through the global filter.
     */
    @Get()
    @ApiDataResponse(HealthView)
    async check(): Promise<HealthView> {
        await boundedQuery(this.db, 'health', () => this.db.get(sql`select 1`), HEALTH_QUERY_TIMEOUT_MS);
        return new HealthView();
    }
}
