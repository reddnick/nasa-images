import { Controller, Get, Inject } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';

import { ApiDataResponse } from '../../common/openapi/api-responses.decorators.js';
import { type AppDatabase, DATABASE } from '../../database/database.js';

export class HealthView {
    @ApiProperty({ enum: ['ok'] }) readonly status = 'ok';
}

@ApiTags('health')
@Controller('health')
export class HealthController {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    /** Answers once the database answers; any failure becomes a 500 through the global filter. */
    @Get()
    @ApiDataResponse(HealthView)
    async check(): Promise<HealthView> {
        await this.db.get(sql`select 1`);
        return new HealthView();
    }
}
