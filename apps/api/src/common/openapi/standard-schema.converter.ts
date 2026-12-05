import type { SwaggerDocumentOptions } from '@nestjs/swagger';
import { toJSONSchema, z } from 'zod';

type StandardSchemaConverter = NonNullable<SwaggerDocumentOptions['standardSchemaConverter']>;

/** Whether a schema converts itself to JSON Schema (Zod classic does; `zod/mini` does not, to stay small). */
function convertsItself(schema: object): boolean {
    const standard: unknown = Reflect.get(schema, '~standard');
    return typeof standard === 'object' && standard !== null && 'jsonSchema' in standard;
}

/**
 * Lets Swagger document the `zod/mini` schemas of `@nasa-search/contracts`
 * (the sync wire format): they carry no `~standard.jsonSchema`, so Swagger
 * would skip them without a word. Zod's own `toJSONSchema` converts any Zod 4
 * schema; schemas that convert themselves are left to Swagger, unchanged.
 */
export const zodMiniSchemaConverter: StandardSchemaConverter = (schema, options) => {
    if (!(schema instanceof z.core.$ZodType) || convertsItself(schema)) return undefined;
    return { schema: toJSONSchema(schema, { target: 'openapi-3.0', io: options.schemaType }) };
};
