// Every table and enum, gathered from the context that owns it (docs/architecture/erd.md).
// drizzle-kit reads this file; DatabaseService passes it to drizzle().
// A context queries only its own tables. Importing another context's table is for foreign keys.
export * from '../school/school.schema.js';
export * from '../auth/auth.schema.js';
export * from '../club/club.schema.js';
export * from '../show/show.schema.js';
export * from '../ticketing/ticketing.schema.js';
export * from '../checkin/checkin.schema.js';
export * from '../notification/notification.schema.js';
export * from '../stats/stats.schema.js';
