import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  deletePayslip,
  downloadPayslipPdf,
  emailPayslip,
  generatePayslip,
  getPayrollAttendanceMetrics,
  listPayslips,
  listSalaryProfiles,
  updatePayslip,
  updateSalaryProfile,
} from '../controllers/payrollController.js';

const router = Router();

const moneyField = z.coerce.number().finite().min(0).max(100000000);

const salaryProfileSchema = z
  .object({
    basicSalary: moneyField.optional(),
    hra: moneyField.optional(),
    conveyanceAllowance: moneyField.optional(),
    specialAllowance: moneyField.optional(),
    otherEarnings: moneyField.optional(),
    performanceIncentive: moneyField.optional(),
    overtimePay: moneyField.optional(),
    professionalTax: moneyField.optional(),
    providentFund: moneyField.optional(),
    tds: moneyField.optional(),
    otherDeductions: moneyField.optional(),
    workLocation: z.string().trim().max(120).optional(),
    bankName: z.string().trim().max(120).optional(),
    accountNumber: z.string().trim().max(40).optional(),
    accountNumberLast4: z.string().trim().max(10).optional(),
    panNumber: z.string().trim().max(20).optional(),
    pfNumber: z.string().trim().max(40).optional(),
    uanNumber: z.string().trim().max(40).optional(),
  })
  .strict();

const earningsPatchSchema = z
  .object({
    basicSalary: moneyField.optional(),
    hra: moneyField.optional(),
    conveyanceAllowance: moneyField.optional(),
    specialAllowance: moneyField.optional(),
    otherEarnings: moneyField.optional(),
    performanceIncentive: moneyField.optional(),
    overtimePay: moneyField.optional(),
  })
  .optional();

const deductionsPatchSchema = z
  .object({
    professionalTax: moneyField.optional(),
    providentFund: moneyField.optional(),
    tds: moneyField.optional(),
    otherDeductions: moneyField.optional(),
  })
  .optional();

const employeeDetailsPatchSchema = z
  .object({
    workLocation: z.string().trim().max(120).optional(),
    bankName: z.string().trim().max(120).optional(),
    accountNumber: z.string().trim().max(40).optional(),
    accountNumberLast4: z.string().trim().max(10).optional(),
    panNumber: z.string().trim().max(20).optional(),
    pfNumber: z.string().trim().max(40).optional(),
    uanNumber: z.string().trim().max(40).optional(),
  })
  .optional();

const generatePayslipSchema = z.object({
  employeeId: z.string().trim().min(1, 'employeeId is required').max(64),
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
  earnings: earningsPatchSchema,
  deductions: deductionsPatchSchema,
  employeeDetails: employeeDetailsPatchSchema,
  saveProfileDefaults: z.boolean().optional(),
  payableDays: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  leavesTaken: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  lopDays: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  paymentDate: z.string().optional(),
  notes: z.string().max(500).optional(),
  allowRevision: z.boolean().optional(),
});

const updatePayslipSchema = z.object({
  earnings: earningsPatchSchema,
  deductions: deductionsPatchSchema,
  employeeDetails: employeeDetailsPatchSchema,
  saveProfileDefaults: z.boolean().optional(),
  payableDays: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  leavesTaken: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  lopDays: z.union([z.coerce.number().finite().min(0).max(31), z.literal(''), z.null()]).optional(),
  paymentDate: z.string().optional(),
  notes: z.string().max(500).optional(),
});

router.use(authenticateJWT);

router.get(
  '/attendance-metrics',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(getPayrollAttendanceMetrics)
);
router.get(
  '/salary-profiles',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(listSalaryProfiles)
);
router.put(
  '/salary-profiles/:employeeId',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(salaryProfileSchema),
  asyncHandler(updateSalaryProfile)
);

router.get('/payslips', asyncHandler(listPayslips));
router.post(
  '/payslips',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(generatePayslipSchema),
  asyncHandler(generatePayslip)
);
router.put(
  '/payslips/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updatePayslipSchema),
  asyncHandler(updatePayslip)
);
router.get('/payslips/:id/pdf', asyncHandler(downloadPayslipPdf));
router.post(
  '/payslips/:id/email',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(emailPayslip)
);
router.delete(
  '/payslips/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deletePayslip)
);

export default router;
