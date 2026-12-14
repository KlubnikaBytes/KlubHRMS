import AuditLog from '../models/AuditLog.js';
import logger from '../utils/logger.js';

export async function recordAudit({
  req,
  action,
  resourceType,
  resourceId = null,
  branchId = null,
  details = null,
}) {
  try {
    await AuditLog.create({
      actorId: req?.user?.id || null,
      actorEmail: req?.user?.email || null,
      actorRole: req?.user?.role || null,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      branchId,
      details,
      ipAddress: req?.ip || null,
    });
  } catch (err) {
    logger.warn('Failed to write audit log', { action, error: err.message });
  }
}
