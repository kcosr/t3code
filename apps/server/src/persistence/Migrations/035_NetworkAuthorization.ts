import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS network_authorization_saved (
      decision_key TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      origin TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS network_authorization_history (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      origin TEXT NOT NULL,
      url TEXT NOT NULL,
      method TEXT NOT NULL,
      decision TEXT NOT NULL,
      scope TEXT NOT NULL,
      decided_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_network_authorization_history_decided_at
    ON network_authorization_history(decided_at DESC)
  `;
});
