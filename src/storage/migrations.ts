/**
 * Forge SQL schema. Applied by migrationRunner from a queue consumer (docs: recommended pattern),
 * triggered on install/major upgrade and hourly (minor upgrades do not fire the upgrade event).
 * Append-only: never edit a shipped migration, add a new one.
 */
import { migrationRunner } from '@forge/sql';

export const MIGRATIONS: [string, string][] = [
  [
    'v001_decisions',
    `CREATE TABLE IF NOT EXISTS decisions (
      id VARCHAR(36) PRIMARY KEY,
      revision INT NOT NULL,
      title VARCHAR(200) NOT NULL,
      statement VARCHAR(500) NOT NULL,
      rationale TEXT NOT NULL,
      status VARCHAR(16) NOT NULL,
      scope_json TEXT NOT NULL,
      rules_json TEXT NOT NULL,
      deciders_json TEXT NOT NULL,
      source_type VARCHAR(32) NOT NULL,
      source_ref VARCHAR(255) NOT NULL,
      source_url VARCHAR(500) NOT NULL,
      source_excerpt VARCHAR(1000) NOT NULL,
      supersedes_id VARCHAR(36) NULL,
      created_by VARCHAR(128) NOT NULL,
      approved_by VARCHAR(128) NULL,
      approved_at BIGINT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      UNIQUE KEY uq_source (source_type, source_ref),
      KEY ix_status (status)
    )`,
  ],
  [
    'v002_evaluations',
    `CREATE TABLE IF NOT EXISTS evaluations (
      eval_key VARCHAR(255) PRIMARY KEY,
      item_type VARCHAR(32) NOT NULL,
      item_id VARCHAR(64) NOT NULL,
      content_hash CHAR(64) NOT NULL,
      decision_id VARCHAR(36) NOT NULL,
      decision_rev INT NOT NULL,
      result VARCHAR(32) NOT NULL,
      hits_json TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      KEY ix_item (item_type, item_id)
    )`,
  ],
  [
    'v003_flags',
    `CREATE TABLE IF NOT EXISTS flags (
      item_type VARCHAR(32) NOT NULL,
      item_id VARCHAR(64) NOT NULL,
      item_key VARCHAR(64) NOT NULL,
      decision_id VARCHAR(36) NOT NULL,
      status VARCHAR(16) NOT NULL,
      result VARCHAR(32) NOT NULL,
      decision_rev INT NOT NULL,
      content_hash CHAR(64) NOT NULL,
      last_eval_key VARCHAR(255) NOT NULL,
      updated_at BIGINT NOT NULL,
      PRIMARY KEY (item_type, item_id, decision_id),
      KEY ix_decision (decision_id, status)
    )`,
  ],
  [
    'v004_resolutions',
    `CREATE TABLE IF NOT EXISTS resolutions (
      id VARCHAR(36) PRIMARY KEY,
      item_type VARCHAR(32) NOT NULL,
      item_id VARCHAR(64) NOT NULL,
      decision_id VARCHAR(36) NOT NULL,
      decision_rev INT NOT NULL,
      action VARCHAR(32) NOT NULL,
      reason VARCHAR(1000) NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      new_decision_id VARCHAR(36) NULL,
      created_at BIGINT NOT NULL,
      KEY ix_item (item_type, item_id)
    )`,
  ],
  [
    'v005_audit',
    `CREATE TABLE IF NOT EXISTS decision_audit (
      id VARCHAR(36) PRIMARY KEY,
      decision_id VARCHAR(36) NOT NULL,
      revision INT NOT NULL,
      action VARCHAR(32) NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      note VARCHAR(1000) NOT NULL,
      created_at BIGINT NOT NULL,
      KEY ix_decision (decision_id)
    )`,
  ],
];

// Enqueue once at module load: migrationRunner is a singleton and must have one invocation (docs).
const runner = MIGRATIONS.reduce((r, [name, ddl]) => r.enqueue(name, ddl), migrationRunner);

export async function runMigrations(): Promise<string[]> {
  return runner.run();
}
