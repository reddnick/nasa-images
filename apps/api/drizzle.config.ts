import { defineConfig } from 'drizzle-kit';

// `pnpm --filter api db:generate` turns the domain tables into SQL migrations
// in ./drizzle, applied at start-up by src/database (ADR-0006).
export default defineConfig({
    dialect: 'sqlite',
    schema: './src/modules/*/*.tables.ts',
    out: './drizzle',
});
