-- todos.status gets 'closed' (over without being done). SQLite cannot change a CHECK in place, and the
-- rebuild cannot run here: drizzle runs a migration in one transaction with foreign keys on, where PRAGMA
-- foreign_keys does nothing and DROP TABLE todos would cascade into its twelve child tables (threads,
-- links, plans, ...). src/db/rebuild-todos.ts rebuilds the table after the migrations, outside a
-- transaction with foreign keys off, on the first start that still has the old CHECK. This file only
-- keeps drizzle's snapshot in step with schema.ts; the statement changes nothing.
UPDATE `todos` SET `status` = `status` WHERE 0;
