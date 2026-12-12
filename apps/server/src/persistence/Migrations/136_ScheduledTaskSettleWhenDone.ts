import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Ghost-only. Earlier Ghost builds ran this as migration 99, 120 or 134, so the column can already
// exist (runMigrations drops that ledger row so upstream's migrations from that id still run, then
// this one no-ops).
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(scheduled_tasks)`;
  if (columns.some((column) => column.name === "settle_when_done")) return;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN settle_when_done INTEGER NOT NULL DEFAULT 0`;
});
