/** Weekly scheduled trigger: personal data reporting (see src/services/privacy.ts and PRIVACY.md). */
import { privacy } from '@forge/api';
import { runPrivacyCycle } from '../services/privacy';
import { SqlStore } from '../storage/sqlStore';

const store = new SqlStore();

export async function reportPersonalData(): Promise<void> {
  const r = await runPrivacyCycle(store, (accounts) => privacy.reportPersonalData(accounts));
  console.info(
    `privacy report: ${String(r.reported)} accounts reported, ${String(r.closed)} closed, ${String(r.rowsErased)} rows erased`,
  );
}
