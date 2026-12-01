import type Database from "better-sqlite3";

const OLD_CHECK = "IN ('open','in_progress','blocked','done')";
const NEW_CHECK = "IN ('open','in_progress','blocked','done','closed')";

/**
 * Widens the status CHECK of todos to 'closed' (the change of migration 0019, which cannot do it itself).
 *
 * SQLite cannot change a CHECK in place, so the table is rebuilt the way the SQLite manual prescribes:
 * foreign keys off, a new table from the current definition, copy, drop, rename, indexes, check. That
 * cannot happen inside drizzle's migration transaction: PRAGMA foreign_keys is a no-op there, and
 * dropping todos with foreign keys on cascades into its twelve child tables (events, links, plans,
 * notifications, ...). So openDb runs this after the migrations, outside a transaction. It does nothing
 * once the CHECK names 'closed', so it is safe on every start, and it works from the table's definition
 * in sqlite_master, so columns later migrations add are carried along.
 *
 * Returns true when it rebuilt the table.
 */
export function rebuildTodosForClosed(sqlite: Database.Database): boolean {
  const table = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'todos'")
    .get() as { sql: string } | undefined;
  if (!table || !table.sql.includes(OLD_CHECK)) return false;
  // "todos"."status" in the CHECKs must name the new table; REFERENCES `todos` (the self references)
  // keeps pointing at the name the table has after the rename, as drizzle's own rebuilds do.
  const create = table.sql
    .replace(/^CREATE TABLE [`"]?todos[`"]?/, "CREATE TABLE `__new_todos`")
    .replaceAll('"todos".', '"__new_todos".')
    .replace(OLD_CHECK, NEW_CHECK);
  if (!create.startsWith("CREATE TABLE `__new_todos`") || !create.includes(NEW_CHECK)) {
    throw new Error(
      "The todos table has an unexpected definition; it was not rebuilt for the closed status.",
    );
  }
  const indexes = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'todos' AND sql IS NOT NULL")
    .all() as { sql: string }[];

  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite.transaction(() => {
      const { n: before } = sqlite.prepare("SELECT count(*) AS n FROM todos").get() as { n: number };
      sqlite.exec(create);
      sqlite.exec("INSERT INTO `__new_todos` SELECT * FROM `todos`");
      sqlite.exec("DROP TABLE `todos`");
      sqlite.exec("ALTER TABLE `__new_todos` RENAME TO `todos`");
      for (const index of indexes) sqlite.exec(index.sql);
      const { n: after } = sqlite.prepare("SELECT count(*) AS n FROM todos").get() as { n: number };
      if (after !== before) throw new Error(`Rebuilding todos kept ${after} of ${before} rows.`);
      const violations = sqlite.pragma("foreign_key_check") as unknown[];
      if (violations.length > 0)
        throw new Error(`Rebuilding todos left ${violations.length} foreign key violations.`);
    })();
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
  return true;
}
