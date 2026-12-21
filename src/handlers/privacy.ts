/** Weekly scheduled trigger: personal data reporting (see src/services/privacy.ts and PRIVACY.md). */
import { privacy } from '@forge/api';
import { runPrivacyCycle, type PrivacyStore, type Reporter } from '../services/privacy';
import { SqlStore } from '../storage/sqlStore';

/** Never throws: a scheduled run is not retried, so the outcome is logged and the next weekly run starts clean. */
export function makeReportPersonalData(store: PrivacyStore, report: Reporter) {
  return async (): Promise<void> => {
    try {
      const r = await runPrivacyCycle(store, report);
      const summary = `privacy report: ${String(r.reported)} accounts reported, ${String(r.closed)} closed, ${String(r.rowsErased)} rows erased`;
      if (r.failedBatches === 0) console.info(summary);
      else console.error(`${summary}; ${String(r.failedBatches)} batch(es) failed: ${r.failures.join('; ')}`);
    } catch (e) {
      console.error(
        'privacy report failed',
        e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error',
      );
    }
  };
}

export const reportPersonalData = makeReportPersonalData(new SqlStore(), (accounts) =>
  privacy.reportPersonalData(accounts),
);
