import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const defaultPrivateStorage = path.resolve(__dirname, '../../storage/private');

const boolStr = z
  .string()
  .optional()
  .transform((v) => v === 'true');

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  JWT_REFRESH_SECRET: z.string().optional().default(''),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  DEVICE_API_SECRET: z.string().min(16, 'DEVICE_API_SECRET must be at least 16 characters'),
  FRONTEND_URL: z.string().min(1, 'FRONTEND_URL is required'),
  APP_PUBLIC_URL: z.string().optional().default(''),
  SERVE_FRONTEND: boolStr,
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).optional(),
  PRIVATE_STORAGE_DIR: z.string().optional().default(defaultPrivateStorage),

  DEVICE_PROTOCOL: z
    .enum(['unconfigured', 'http_push', 'adms_push', 'etimeoffice_cloud', 'lan_sync_agent'])
    .default('unconfigured'),
  DEVICE_PROTOCOL_VERIFIED: boolStr,
  DEVICE_PUSH_PATH: z.string().default('/api/attendance/device-push'),
  TIMEZONE: z.string().default('Asia/Kolkata'),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  SIMULATOR_ENABLED: boolStr,
  DEVICE_OFFLINE_THRESHOLD_SEC: z.coerce.number().int().min(30).default(300),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(2000),

  // Super Admin Bootstrap (supports SUPER_ADMIN_* and legacy ADMIN_*)
  SUPER_ADMIN_USERNAME: z.string().optional().or(z.literal('')),
  SUPER_ADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  SUPER_ADMIN_PASSWORD: z.string().optional().or(z.literal('')),
  SUPER_ADMIN_NAME: z.string().optional().or(z.literal('')),
  ADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  ADMIN_PASSWORD: z.string().optional().or(z.literal('')),
  ADMIN_NAME: z.string().optional().or(z.literal('')),

  // CEO & Manager Bootstrap Credentials
  CEO_USERNAME: z.string().optional().or(z.literal('')),
  CEO_EMAIL: z.string().email().optional().or(z.literal('')),
  CEO_PASSWORD: z.string().optional().or(z.literal('')),
  CEO_NAME: z.string().optional().or(z.literal('')),
  CEO_EMPLOYEE_ID: z.string().optional().or(z.literal('')),

  MANAGER_USERNAME: z.string().optional().or(z.literal('')),
  MANAGER_EMAIL: z.string().email().optional().or(z.literal('')),
  MANAGER_PASSWORD: z.string().optional().or(z.literal('')),
  MANAGER_NAME: z.string().optional().or(z.literal('')),
  MANAGER_EMPLOYEE_ID: z.string().optional().or(z.literal('')),

  // eTimeOffice Cloud API (optional)
  ETIMEOFFICE_API_BASE_URL: z.string().optional().or(z.literal('')),
  ETIMEOFFICE_CORP_ID: z.string().optional().or(z.literal('')),
  ETIMEOFFICE_USERNAME: z.string().optional().or(z.literal('')),
  ETIMEOFFICE_PASSWORD: z.string().optional().or(z.literal('')),

  // Z900 LAN Sync Bridge
  Z900_HOST: z.string().default('192.168.1.2'),
  Z900_PORT: z.coerce.number().int().min(1).max(65535).default(5005),
  Z900_MACHINE_NO: z.coerce.number().int().min(1).default(1),
  Z900_PASSWORD: z.coerce.number().int().min(0).default(0),
  Z900_BRANCH_ID: z.string().default('HQ-MAIN'),
  Z900_DEVICE_ID: z.string().default('Z900-LAN-01'),
  Z900_AUTO_SYNC: boolStr,
  Z900_POLL_INTERVAL_SEC: z.coerce.number().int().min(1).default(2),

  // Leave Application Mailer
  LEAVE_SMTP_HOST: z.string().optional().default(''),
  LEAVE_SMTP_PORT: z.coerce.number().int().optional().default(465),
  LEAVE_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  LEAVE_EMAIL_USER: z.string().optional().default(''),
  LEAVE_EMAIL_PASS: z.string().optional().default(''),
  LEAVE_EMAIL_FROM: z.string().optional().default('klubnika.bytes.email@gmail.com'),
  LEAVE_EMAIL_TO: z.string().optional().default('asifshaikh@klubnikabytes.com'),
  LEAVE_EMAIL_CC: z.string().optional().default('hr@klubnikabytes.com'),

  // Payslip Mailer
  PAYSLIP_SMTP_HOST: z.string().optional().default(''),
  PAYSLIP_SMTP_PORT: z.coerce.number().int().optional().default(465),
  PAYSLIP_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  PAYSLIP_EMAIL_USER: z.string().optional().default(''),
  PAYSLIP_EMAIL_PASS: z.string().optional().default(''),
  PAYSLIP_EMAIL_FROM: z.string().optional().default('prachi.chandra@klubnikabytes.com'),

  // IT Helpdesk Mailer
  IT_SMTP_HOST: z.string().optional().default(''),
  IT_SMTP_PORT: z.coerce.number().int().optional().default(465),
  IT_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  IT_EMAIL_USER: z.string().optional().default(''),
  IT_EMAIL_PASS: z.string().optional().default(''),
  IT_EMAIL_FROM: z.string().optional().default(''),
  IT_EMAIL_TO: z.string().optional().default('ithelpdesk@klubnikabytes.com'),

  // General Application / Activation / Password Reset Mailer
  APP_SMTP_HOST: z.string().optional().default(''),
  APP_SMTP_PORT: z.coerce.number().int().optional().default(465),
  APP_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  APP_EMAIL_USER: z.string().optional().default(''),
  APP_EMAIL_PASS: z.string().optional().default(''),
  APP_EMAIL_FROM: z.string().optional().default(''),

  // PIP Mailer
  PIP_SMTP_HOST: z.string().optional().default(''),
  PIP_SMTP_PORT: z.coerce.number().int().optional().default(465),
  PIP_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  PIP_EMAIL_USER: z.string().optional().default(''),
  PIP_EMAIL_PASS: z.string().optional().default(''),
  PIP_EMAIL_FROM: z.string().optional().default('prachi.chandra@klubnikabytes.com'),
  PIP_EMAIL_CC: z.string().optional().default('asifshaikh@klubnikabytes.com'),

  // Leave Decision Mailer
  LEAVE_DECISION_SMTP_HOST: z.string().optional().default(''),
  LEAVE_DECISION_SMTP_PORT: z.coerce.number().int().optional().default(465),
  LEAVE_DECISION_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  LEAVE_DECISION_EMAIL_USER: z.string().optional().default(''),
  LEAVE_DECISION_EMAIL_PASS: z.string().optional().default(''),
  LEAVE_DECISION_EMAIL_FROM: z.string().optional().default('prachi.chandra@klubnikabytes.com'),
  LEAVE_DECISION_EMAIL_CC: z.string().optional().default('asifshaikh@klubnikabytes.com'),

  // Attendance Missed-Punch & Outside-Office Alert Mailer
  ATTENDANCE_ALERT_SMTP_HOST: z.string().optional().default(''),
  ATTENDANCE_ALERT_SMTP_PORT: z.coerce.number().int().optional().default(465),
  ATTENDANCE_ALERT_SMTP_SECURE: z.string().optional().transform((v) => v !== 'false'),
  ATTENDANCE_ALERT_EMAIL_USER: z.string().optional().default(''),
  ATTENDANCE_ALERT_EMAIL_PASS: z.string().optional().default(''),
  ATTENDANCE_ALERT_EMAIL_FROM: z.string().optional().default('klubnika.bytes.email@gmail.com'),
});

export function loadEnv(overrides = {}) {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }

  const data = parsed.data;
  if (!data.JWT_REFRESH_SECRET) {
    data.JWT_REFRESH_SECRET = `${data.JWT_SECRET}_refresh`;
  }
  if (!data.APP_PUBLIC_URL) {
    data.APP_PUBLIC_URL = data.FRONTEND_URL.split(',')[0].trim();
  }
  if (!data.PRIVATE_STORAGE_DIR) {
    data.PRIVATE_STORAGE_DIR = defaultPrivateStorage;
  }

  // Enforce strong secrets in production
  if (data.NODE_ENV === 'production') {
    const insecurePatterns = ['replace_with', 'dev_jwt_secret', 'dev_device_secret', 'changeme'];
    for (const pattern of insecurePatterns) {
      if (
        data.JWT_SECRET.toLowerCase().includes(pattern) ||
        data.JWT_REFRESH_SECRET.toLowerCase().includes(pattern) ||
        data.DEVICE_API_SECRET.toLowerCase().includes(pattern)
      ) {
        throw new Error('Insecure placeholder secrets are not allowed in production');
      }
    }
  }

  return Object.freeze(data);
}

const env = loadEnv();
export default env;
