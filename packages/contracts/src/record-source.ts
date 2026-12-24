import { z } from 'zod';

/**
 * Where a value came from: typed or tapped by the user, or read from Apple Health or Health Connect
 * (spec 027). A typed value always wins over an imported one.
 */
export const RecordSourceSchema = z.enum(['manual', 'health_import']);
export type RecordSource = z.infer<typeof RecordSourceSchema>;

/** The platform health store an imported value was read from (spec 027). */
export const HealthPlatformSchema = z.enum(['apple_health', 'health_connect']);
export type HealthPlatform = z.infer<typeof HealthPlatformSchema>;
