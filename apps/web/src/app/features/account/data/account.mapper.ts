import { Account, AccountDto } from './account.models';

export function toAccount(dto: AccountDto): Account {
    return { id: dto.id, email: dto.email, createdAt: dto.createdAt, lastSignInAt: dto.lastSignInAt };
}
