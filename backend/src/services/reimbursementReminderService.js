import { markOverdueReimbursements } from '../utils/reimbursementHelper.js';
import logger from '../utils/logger.js';

let reimbInterval = null;
let reimbStartupTimeout = null;
let jobRunning = false;

export async function runReimbursementOverdueCheck({ nowDate = null } = {}) {
  const currentNow = nowDate ? new Date(nowDate) : new Date();
  return markOverdueReimbursements({ nowDate: currentNow });
}

export function startReimbursementScheduler() {
  if (reimbInterval) return;

  const safeRun = async () => {
    if (jobRunning) return;
    jobRunning = true;
    try {
      await runReimbursementOverdueCheck();
    } catch (err) {
      logger.error('Reimbursement overdue check failed', { message: err?.message });
    } finally {
      jobRunning = false;
    }
  };

  reimbStartupTimeout = setTimeout(safeRun, 25_000);
  reimbInterval = setInterval(safeRun, 60 * 60 * 1000);
}

export function stopReimbursementScheduler() {
  if (reimbStartupTimeout) {
    clearTimeout(reimbStartupTimeout);
    reimbStartupTimeout = null;
  }
  if (reimbInterval) {
    clearInterval(reimbInterval);
    reimbInterval = null;
  }
}
