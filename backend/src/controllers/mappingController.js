import Employee from '../models/Employee.js';
import BiometricDevice from '../models/BiometricDevice.js';
import EmployeeDeviceMapping from '../models/EmployeeDeviceMapping.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { assertBranchAccess, resolveBranchScope } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';

export async function createMapping(req, res) {
  const { employeeId, deviceId, deviceUserId, isActive = true } = req.body;

  const [employee, device] = await Promise.all([
    Employee.findOne({ employeeId: employeeId.trim() }),
    BiometricDevice.findOne({ deviceId: deviceId.trim() }),
  ]);

  if (!employee) throw new NotFoundError(`Employee '${employeeId}' not found`);
  if (!device) throw new NotFoundError(`Device '${deviceId}' not found`);

  assertBranchAccess(req, device.branchId);

  const existingActive = await EmployeeDeviceMapping.findOne({
    deviceId: device.deviceId,
    deviceUserId: String(deviceUserId).trim(),
    isActive: true,
  });

  if (existingActive && existingActive.employeeId !== employee.employeeId) {
    throw new ConflictError(
      `Device User ID '${deviceUserId}' on device '${device.deviceId}' is already mapped to employee '${existingActive.employeeId}'`
    );
  }

  const mapping = await EmployeeDeviceMapping.findOneAndUpdate(
    {
      employeeId: employee.employeeId,
      deviceId: device.deviceId,
      deviceUserId: String(deviceUserId).trim(),
    },
    {
      $set: {
        employeeName: employee.employeeName,
        branchId: device.branchId,
        isActive,
      },
    },
    { upsert: true, new: true }
  );

  // Sync primary deviceUserId if not already set on employee
  if (!employee.deviceUserId) {
    employee.deviceUserId = String(deviceUserId).trim();
    await employee.save();
  }

  await recordAudit({
    req,
    action: 'EMPLOYEE_DEVICE_MAPPED',
    resourceType: 'EmployeeDeviceMapping',
    resourceId: mapping._id,
    branchId: device.branchId,
    details: { employeeId: employee.employeeId, deviceId: device.deviceId, deviceUserId },
  });

  res.status(201).json({
    success: true,
    data: mapping.toJSON(),
  });
}

export async function listMappings(req, res) {
  const branchScope = resolveBranchScope(req, req.query.branchId || null);
  const filter = {};
  if (branchScope) filter.branchId = branchScope;
  if (req.query.deviceId) filter.deviceId = req.query.deviceId;
  if (req.query.employeeId) filter.employeeId = req.query.employeeId;
  if (req.query.isActive !== undefined) filter.isActive = req.query.isActive === 'true';

  const mappings = await EmployeeDeviceMapping.find(filter).sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: mappings,
  });
}

export async function updateMapping(req, res) {
  const mapping = await EmployeeDeviceMapping.findById(req.params.id);
  if (!mapping) throw new NotFoundError('Mapping not found');

  assertBranchAccess(req, mapping.branchId);

  if (req.body.deviceUserId !== undefined) {
    mapping.deviceUserId = String(req.body.deviceUserId).trim();
  }
  if (req.body.isActive !== undefined) {
    mapping.isActive = Boolean(req.body.isActive);
  }
  await mapping.save();

  res.json({
    success: true,
    data: mapping.toJSON(),
  });
}

export async function deleteMapping(req, res) {
  const mapping = await EmployeeDeviceMapping.findById(req.params.id);
  if (!mapping) throw new NotFoundError('Mapping not found');

  assertBranchAccess(req, mapping.branchId);
  await EmployeeDeviceMapping.deleteOne({ _id: mapping._id });

  res.json({
    success: true,
    message: 'Employee-device mapping removed',
  });
}
