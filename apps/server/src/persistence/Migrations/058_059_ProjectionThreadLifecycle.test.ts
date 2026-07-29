import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/unstable/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";
import * as NodeSqliteClient from "../NodeSqliteClient.ts";

it.layer(Layer.mergeAll(NodeSqliteClient.layerMemory()))(
  "058_059_ProjectionThreadLifecycle",
  (it) => {
    it.effect("applies upstream lifecycle columns after the deployed voice migration lineage", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 57 });

        const columnsBefore = yield* sql<{ readonly name: string }>`
          PRAGMA table_info(projection_threads)
        `;
        assert.isFalse(columnsBefore.some((column) => column.name === "settled_at"));
        assert.isFalse(columnsBefore.some((column) => column.name === "snoozed_at"));

        const executed = yield* runMigrations({ toMigrationInclusive: 59 });
        assert.deepStrictEqual(executed, [
          [58, "ProjectionThreadsSettled"],
          [59, "ProjectionThreadsSnoozed"],
        ]);

        const columnsAfter = yield* sql<{ readonly name: string }>`
          PRAGMA table_info(projection_threads)
        `;
        const columnNames = new Set(columnsAfter.map((column) => column.name));
        assert.isTrue(columnNames.has("settled_override"));
        assert.isTrue(columnNames.has("settled_at"));
        assert.isTrue(columnNames.has("snoozed_until"));
        assert.isTrue(columnNames.has("snoozed_at"));
      }),
    );
  },
);
