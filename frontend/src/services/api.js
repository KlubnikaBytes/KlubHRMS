import axios from 'axios';

const defaultApiBase =
  typeof window !== 'undefined' && window.location?.origin
    ? `${window.location.origin}/api`
    : '/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || defaultApiBase;
const TOKEN_STORAGE_KEY = 'teamoffice_hrtech_jwt';

export function getAuthToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export class ApiError extends Error {
  constructor(message, status, code, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

let refreshPromise = null;

async function request(path, { method = 'GET', body, headers = {}, auth = true, responseType = 'json' } = {}) {
  const token = getAuthToken();
  const finalHeaders = { ...headers };

  if (body !== undefined && !(body instanceof FormData)) {
    finalHeaders['Content-Type'] = 'application/json';
  }
  if (auth && token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await http.request({
      url: path,
      method,
      headers: finalHeaders,
      data: body,
      responseType,
    });
    return res.data;
  } catch (err) {
    const status = err.response?.status || 500;
    const data = err.response?.data;

    // Attempt silent refresh once on 401 for authenticated requests
    if (
      status === 401 &&
      auth &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/refresh')
    ) {
      try {
        if (!refreshPromise) {
          refreshPromise = http.post('/auth/refresh').finally(() => {
            refreshPromise = null;
          });
        }
        const refreshRes = await refreshPromise;
        const newToken = refreshRes?.data?.data?.token;
        if (newToken) {
          setAuthToken(newToken);
          finalHeaders.Authorization = `Bearer ${newToken}`;
          const retry = await http.request({
            url: path,
            method,
            headers: finalHeaders,
            data: body,
            responseType,
          });
          return retry.data;
        }
      } catch {
        setAuthToken(null);
      }
    }

    const errObj = data?.error || {};
    throw new ApiError(
      errObj.message || err.message || `Request failed with status ${status}`,
      status,
      errObj.code || 'API_ERROR',
      errObj.details || null
    );
  }
}

export const api = {
  // Auth
  getBootstrapStatus: () => request('/auth/bootstrap-status', { auth: false }),
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload, auth: false }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  getMe: () => request('/auth/me'),
  changePassword: (payload) => request('/auth/change-password', { method: 'POST', body: payload }),
  forgotPassword: (payload) => request('/auth/forgot-password', { method: 'POST', body: payload, auth: false }),
  resetPassword: (payload) => request('/auth/reset-password', { method: 'POST', body: payload, auth: false }),
  activateAccount: (payload) => request('/auth/activate-account', { method: 'POST', body: payload, auth: false }),
  getSessions: () => request('/auth/sessions'),

  // Users, Settings & Audit
  listUsers: (params) => request(`/users${buildQuery(params)}`),
  createUser: (payload) => request('/users', { method: 'POST', body: payload }),
  updateUser: (id, payload) => request(`/users/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  getAuditLogs: (params) => request(`/users/audit-logs${buildQuery(params)}`),
  getEmailLogs: (params) => request(`/users/email-logs${buildQuery(params)}`),
  getCompanySettings: () => request('/users/company-settings'),
  updateCompanySettings: (payload) => request('/users/company-settings', { method: 'PUT', body: payload }),

  // System & Dashboards
  getHealth: () => request('/health', { auth: false }),
  getDashboardStats: (params) => request(`/dashboard/stats${buildQuery(params)}`),
  getRoleDashboard: (params) => request(`/reports/dashboard${buildQuery(params)}`),
  getProtocolStatus: () => request('/integration/protocol-status'),

  // Devices (Z900 preserved)
  listDevices: (params) => request(`/devices${buildQuery(params)}`),
  getDevice: (id) => request(`/devices/${encodeURIComponent(id)}`),
  registerDevice: (payload) => request('/devices/register', { method: 'POST', body: payload }),
  updateDevice: (id, payload) =>
    request(`/devices/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  getDeviceStatus: (id) => request(`/devices/${encodeURIComponent(id)}/status`),
  getDeviceLogs: (id, params) =>
    request(`/devices/${encodeURIComponent(id)}/logs${buildQuery(params)}`),
  testDeviceConnection: (id) =>
    request(`/devices/${encodeURIComponent(id)}/test-connection`, { method: 'POST' }),
  syncDevice: (id) => request(`/devices/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
  rotateDeviceToken: (id) =>
    request(`/devices/${encodeURIComponent(id)}/rotate-token`, { method: 'POST' }),

  // Employees & Organization
  listEmployees: (params) => request(`/employees${buildQuery(params)}`),
  createEmployee: (payload) => request('/employees', { method: 'POST', body: payload }),
  updateEmployee: (id, payload) =>
    request(`/employees/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteEmployee: (id, mode = 'deactivate') =>
    request(`/employees/${encodeURIComponent(id)}${buildQuery({ mode })}`, { method: 'DELETE' }),
  getEmployeeProfile: (id) => request(`/employees/${encodeURIComponent(id)}/profile`),
  updateEmployeeProfile: (id, payload) =>
    request(`/employees/${encodeURIComponent(id)}/profile`, { method: 'PUT', body: payload }),
  uploadProfilePhoto: (id, formData) =>
    request(`/employees/${encodeURIComponent(id)}/photo`, { method: 'POST', body: formData }),
  getEmployeeCredentials: (id) =>
    request(`/employees/${encodeURIComponent(id)}/credentials`),
  setupEmployeeLogin: (id, payload) =>
    request(`/employees/${encodeURIComponent(id)}/setup-login`, { method: 'POST', body: payload }),
  getOrgMetadata: () => request('/employees/org/metadata'),
  createDepartment: (payload) => request('/employees/org/departments', { method: 'POST', body: payload }),
  updateDepartment: (id, payload) =>
    request(`/employees/org/departments/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteDepartment: (id) =>
    request(`/employees/org/departments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createDesignation: (payload) => request('/employees/org/designations', { method: 'POST', body: payload }),
  updateDesignation: (id, payload) =>
    request(`/employees/org/designations/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteDesignation: (id) =>
    request(`/employees/org/designations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createShift: (payload) => request('/employees/org/shifts', { method: 'POST', body: payload }),

  // Mappings
  listMappings: (params) => request(`/mappings${buildQuery(params)}`),
  createMapping: (payload) => request('/mappings', { method: 'POST', body: payload }),
  deleteMapping: (id) => request(`/mappings/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Attendance (Z900 + Analytics + Regularization)
  listAttendance: (params) => request(`/attendance${buildQuery(params)}`),
  getTodayAttendance: (params) => request(`/attendance/today${buildQuery(params)}`),
  getMyAttendanceSummary: (params) => request(`/attendance/my-summary${buildQuery(params)}`),
  getDailyAttendanceSummary: (params) => request(`/attendance/daily-summary${buildQuery(params)}`),
  listRegularizations: (params) => request(`/attendance/regularizations${buildQuery(params)}`),
  createRegularization: (payload) =>
    request('/attendance/regularizations', { method: 'POST', body: payload }),
  decideRegularization: (id, payload) =>
    request(`/attendance/regularizations/${encodeURIComponent(id)}/decision`, {
      method: 'PATCH',
      body: payload,
    }),
  createManualAttendance: (payload) =>
    request('/attendance/manual', { method: 'POST', body: payload }),
  simulatePunch: (payload) => request('/attendance/simulate', { method: 'POST', body: payload }),
  exportAttendanceCsv: (params) =>
    request(`/attendance/export/csv${buildQuery(params)}`, { responseType: 'blob' }),

  // Leave Management
  listLeaveTypes: () => request('/leave/types'),
  createLeaveType: (payload) => request('/leave/types', { method: 'POST', body: payload }),
  updateLeaveType: (id, payload) =>
    request(`/leave/types/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteLeaveType: (id) =>
    request(`/leave/types/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listLeaveBalances: (params) => request(`/leave/balances${buildQuery(params)}`),
  upsertLeaveBalance: (payload) => request('/leave/balances', { method: 'PUT', body: payload }),
  listLeaveApplications: (params) => request(`/leave/applications${buildQuery(params)}`),
  submitLeaveApplication: (payload) => request('/leave/applications', { method: 'POST', body: payload }),
  decideLeaveApplication: (id, payload) =>
    request(`/leave/applications/${encodeURIComponent(id)}/decision`, { method: 'PATCH', body: payload }),
  withdrawLeaveApplication: (id, payload = {}) =>
    request(`/leave/applications/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: payload }),
  downloadLeaveDocument: (id) =>
    request(`/leave/applications/${encodeURIComponent(id)}/document`, { responseType: 'blob' }),

  // Payroll & Payslips
  getPayrollAttendanceMetrics: (params) => request(`/payroll/attendance-metrics${buildQuery(params)}`),
  listSalaryProfiles: (params) => request(`/payroll/salary-profiles${buildQuery(params)}`),
  updateSalaryProfile: (empId, payload) =>
    request(`/payroll/salary-profiles/${encodeURIComponent(empId)}`, { method: 'PUT', body: payload }),
  listPayslips: (params) => request(`/payroll/payslips${buildQuery(params)}`),
  generatePayslip: (payload) => request('/payroll/payslips', { method: 'POST', body: payload }),
  updatePayslip: (id, payload) =>
    request(`/payroll/payslips/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  getPayslipPdfBlob: (id, download = false) =>
    request(`/payroll/payslips/${encodeURIComponent(id)}/pdf${buildQuery(download ? { download: 1 } : {})}`, {
      responseType: 'blob',
    }),
  emailPayslip: (id, payload = {}) =>
    request(`/payroll/payslips/${encodeURIComponent(id)}/email`, { method: 'POST', body: payload }),
  deletePayslip: (id) =>
    request(`/payroll/payslips/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // IT Helpdesk
  getItHelpdeskDashboard: (params) => request(`/it-tickets/dashboard${buildQuery(params)}`),
  listTickets: (params) => request(`/it-tickets${buildQuery(params)}`),
  createTicket: (payload) => request('/it-tickets', { method: 'POST', body: payload }),
  getTicketDetail: (id) => request(`/it-tickets/${encodeURIComponent(id)}`),
  updateTicket: (id, payload) =>
    request(`/it-tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  addTicketComment: (id, payload) =>
    request(`/it-tickets/${encodeURIComponent(id)}/comments`, { method: 'POST', body: payload }),
  downloadTicketAttachment: (ticketId, attId) =>
    request(`/it-tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attId)}`, {
      responseType: 'blob',
    }),

  // HR Helpdesk
  getHrHelpdeskDashboard: (params) => request(`/hr-tickets/dashboard${buildQuery(params)}`),
  listHrTickets: (params) => request(`/hr-tickets${buildQuery(params)}`),
  createHrTicket: (payload) => request('/hr-tickets', { method: 'POST', body: payload }),
  getHrTicketDetail: (id) => request(`/hr-tickets/${encodeURIComponent(id)}`),
  updateHrTicket: (id, payload) =>
    request(`/hr-tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  addHrTicketComment: (id, payload) =>
    request(`/hr-tickets/${encodeURIComponent(id)}/comments`, { method: 'POST', body: payload }),
  downloadHrTicketAttachment: (ticketId, attId) =>
    request(`/hr-tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attId)}`, {
      responseType: 'blob',
    }),

  // Performance Improvement Plans (PIP)
  getPipDashboard: (params) => request(`/pip/dashboard${buildQuery(params)}`),
  createPip: (payload) => request('/pip', { method: 'POST', body: payload }),
  getPipDetail: (id) => request(`/pip/${encodeURIComponent(id)}`),
  acknowledgePip: (id, payload) =>
    request(`/pip/${encodeURIComponent(id)}/acknowledge`, { method: 'POST', body: payload || {} }),
  addPipCheckIn: (id, payload) =>
    request(`/pip/${encodeURIComponent(id)}/check-ins`, { method: 'POST', body: payload }),
  updatePip: (id, payload) =>
    request(`/pip/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  sendPipWeeklyReminder: (id) =>
    request(`/pip/${encodeURIComponent(id)}/remind`, { method: 'POST', body: {} }),

  // Comp-Off (Compensatory Off)
  listCompOffClaims: (params) => request(`/comp-off${buildQuery(params)}`),
  checkCompOffDate: (date, hoursWorked) =>
    request(`/comp-off/check-date${buildQuery({ date, hoursWorked: hoursWorked || undefined })}`),
  getCompOffDetail: (id) => request(`/comp-off/${encodeURIComponent(id)}`),
  submitCompOffClaim: (formData) => request('/comp-off', { method: 'POST', body: formData }),
  cancelCompOffClaim: (id) =>
    request(`/comp-off/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} }),
  decideCompOffClaim: (id, payload) =>
    request(`/comp-off/${encodeURIComponent(id)}/decision`, { method: 'PATCH', body: payload }),
  adjustCompOffClaim: (id, payload) =>
    request(`/comp-off/${encodeURIComponent(id)}/adjust`, { method: 'POST', body: payload }),
  getCompOffAttachmentBlob: (id) =>
    request(`/comp-off/${encodeURIComponent(id)}/attachment`, { responseType: 'blob' }),

  // Reimbursements
  listReimbursements: (params) => request(`/reimbursement${buildQuery(params)}`),
  getReimbursementDetail: (id) => request(`/reimbursement/${encodeURIComponent(id)}`),
  submitReimbursement: (formData) => request('/reimbursement', { method: 'POST', body: formData }),
  updateReimbursement: (id, formData) =>
    request(`/reimbursement/${encodeURIComponent(id)}`, { method: 'PATCH', body: formData }),
  cancelReimbursement: (id) =>
    request(`/reimbursement/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} }),
  decideReimbursement: (id, payload) =>
    request(`/reimbursement/${encodeURIComponent(id)}/decision`, { method: 'PATCH', body: payload }),
  markReimbursementPaid: (id, payload) =>
    request(`/reimbursement/${encodeURIComponent(id)}/pay`, { method: 'POST', body: payload }),
  getReimbursementReceiptBlob: (id) =>
    request(`/reimbursement/${encodeURIComponent(id)}/receipt`, { responseType: 'blob' }),
  exportReimbursementsCsv: (params) =>
    request(`/reimbursement/export${buildQuery(params)}`, { responseType: 'blob' }),

  // Resignations
  listResignations: (params) => request(`/resignations${buildQuery(params)}`),
  submitResignation: (payload) => request('/resignations', { method: 'POST', body: payload }),
  getResignationDetail: (id) => request(`/resignations/${encodeURIComponent(id)}`),
  managementDecisionResignation: (id, payload) =>
    request(`/resignations/${encodeURIComponent(id)}/decision`, { method: 'PATCH', body: payload }),
  updateResignationWorkflow: (id, payload) =>
    request(`/resignations/${encodeURIComponent(id)}/workflow`, { method: 'PATCH', body: payload }),
  finalizeSeparation: (id, payload = {}) =>
    request(`/resignations/${encodeURIComponent(id)}/finalize`, { method: 'POST', body: payload }),
  withdrawResignation: (id, payload = {}) =>
    request(`/resignations/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: payload }),

  // Documents
  listDocuments: (params) => request(`/documents${buildQuery(params)}`),
  uploadDocument: (formData) => request('/documents', { method: 'POST', body: formData }),
  replaceDocumentVersion: (id, formData) =>
    request(`/documents/${encodeURIComponent(id)}/replace`, { method: 'POST', body: formData }),
  verifyDocument: (id, payload) =>
    request(`/documents/${encodeURIComponent(id)}/verify`, { method: 'PATCH', body: payload }),
  getDocumentVersions: (id) => request(`/documents/${encodeURIComponent(id)}/versions`),
  downloadDocumentBlob: (id, version = null) =>
    request(`/documents/${encodeURIComponent(id)}/download${buildQuery(version ? { version } : {})}`, {
      responseType: 'blob',
    }),

  // Company Policies (Sections, Subsections, Files & Acknowledgements)
  listPolicySections: () => request('/policies/sections'),
  createPolicySection: (payload) => request('/policies/sections', { method: 'POST', body: payload }),
  updatePolicySection: (id, payload) =>
    request(`/policies/sections/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deletePolicySection: (id, force = false) =>
    request(`/policies/sections/${encodeURIComponent(id)}${buildQuery(force ? { force: true } : {})}`, {
      method: 'DELETE',
    }),
  addPolicySubsection: (sectionId, payload) =>
    request(`/policies/sections/${encodeURIComponent(sectionId)}/subsections`, {
      method: 'POST',
      body: payload,
    }),
  updatePolicySubsection: (sectionId, subId, payload) =>
    request(`/policies/sections/${encodeURIComponent(sectionId)}/subsections/${encodeURIComponent(subId)}`, {
      method: 'PATCH',
      body: payload,
    }),
  deletePolicySubsection: (sectionId, subId) =>
    request(`/policies/sections/${encodeURIComponent(sectionId)}/subsections/${encodeURIComponent(subId)}`, {
      method: 'DELETE',
    }),
  listPolicies: (params) => request(`/policies${buildQuery(params)}`),
  uploadPolicy: (formData) => request('/policies', { method: 'POST', body: formData }),
  updatePolicy: (id, formData) =>
    request(`/policies/${encodeURIComponent(id)}`, { method: 'PATCH', body: formData }),
  deletePolicy: (id) => request(`/policies/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  downloadPolicyBlob: (id, download = false) =>
    request(`/policies/${encodeURIComponent(id)}/download${buildQuery(download ? { download: 1 } : {})}`, {
      responseType: 'blob',
    }),
  acknowledgePolicy: (id) =>
    request(`/policies/${encodeURIComponent(id)}/acknowledge`, { method: 'POST' }),

  // Calendar
  listCalendarEvents: (params) => request(`/calendar${buildQuery(params)}`),
  createCalendarEvent: (payload) => request('/calendar', { method: 'POST', body: payload }),
  updateCalendarEvent: (id, payload) =>
    request(`/calendar/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteCalendarEvent: (id) => request(`/calendar/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listCalendarDocuments: (params) => request(`/calendar/documents${buildQuery(params)}`),
  uploadCalendarDocument: (formData) => request('/calendar/documents', { method: 'POST', body: formData }),
  downloadCalendarDocumentBlob: (id, download = false) =>
    request(`/calendar/documents/${encodeURIComponent(id)}/download${buildQuery(download ? { download: 1 } : {})}`, {
      responseType: 'blob',
    }),
  deleteCalendarDocument: (id) =>
    request(`/calendar/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Notifications
  listNotifications: (params) => request(`/notifications${buildQuery(params)}`),
  markNotificationRead: (id) => request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => request('/notifications/mark-all-read', { method: 'POST' }),

  // Reports
  getHoursAnalytics: (params) => request(`/reports/hours-analytics${buildQuery(params)}`),
  getReport: (type, params) => request(`/reports/${encodeURIComponent(type)}${buildQuery(params)}`),
  exportReportCsv: (type, params) =>
    request(`/reports/${encodeURIComponent(type)}/csv${buildQuery(params)}`, { responseType: 'blob' }),
};
