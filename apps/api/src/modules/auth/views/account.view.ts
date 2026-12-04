import { ApiProperty } from '@nestjs/swagger';

import type { AccountEntity } from '../account.entity.js';

/** The account as the client sees it — never the password hash (FR-018). */
export class AccountView {
    @ApiProperty({ format: 'uuid', description: 'Ties a device copy to one account (sync FR-018).' })
    readonly id: string;

    @ApiProperty({ format: 'email', example: 'ann@example.com' })
    readonly email: string;

    @ApiProperty({ format: 'date-time' })
    readonly createdAt: string;

    @ApiProperty({ format: 'date-time' })
    readonly lastSignInAt: string;

    private constructor(entity: AccountEntity) {
        this.id = entity.id;
        this.email = entity.email;
        this.createdAt = entity.createdAt.toISOString();
        this.lastSignInAt = entity.lastSignInAt.toISOString();
    }

    static from(entity: AccountEntity): AccountView {
        return new AccountView(entity);
    }
}
