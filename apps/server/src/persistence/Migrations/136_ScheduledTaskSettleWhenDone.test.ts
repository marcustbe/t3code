import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { migrationManifest, runMigrations } from "../Migrations.ts";
import ScheduledTaskSettleWhenDone from "./136_ScheduledTaskSettleWhenDone.ts";

// Earlier Ghost builds recorded this migration as 99, then 120, then 134.
for (const recordedAs of [99, 134] as const) {
  it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))(
    `136_ScheduledTaskSettleWhenDone recorded as ${recordedAs}`,
    (it) => {
      it.effect(`upgrades a database that ran it as Ghost's migration ${recordedAs}`, () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* runMigrations({ toMigrationInclusive: recordedAs - 1 });
          yield* ScheduledTaskSettleWhenDone;
          yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (${recordedAs}, 'ScheduledTaskSettleWhenDone')`;

          yield* runMigrations();

          const history = yield* sql<{ readonly migration_id: number; readonly name: string }>`
            SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
          `;
          assert.deepStrictEqual(
            history.map((row) => [row.migration_id, row.name] as const),
            migrationManifest,
          );
          const indexes = yield* sql`
            SELECT name FROM sqlite_master
            WHERE type = 'index' AND name = 'orchestration_v2_projection_turn_items_usage_limit_idx'
          `;
          assert.strictEqual(indexes.length, 1);
          const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(scheduled_tasks)`;
          assert.strictEqual(
            columns.filter((column) => column.name === "settle_when_done").length,
            1,
          );
          assert.strictEqual(columns.filter((column) => column.name === "gate_script").length, 1);
        }),
      );
    },
  );
}
