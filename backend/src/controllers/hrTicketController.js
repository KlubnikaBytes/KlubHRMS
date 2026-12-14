import HRTicket from '../models/HRTicket.js';
import HRTicketComment from '../models/HRTicketComment.js';
import { buildHrTicketNotificationEmail } from '../services/emailService.js';
import { canUserHandleHrTickets, isEmployeeHrSupportAgent } from '../utils/hrHelpdeskHelper.js';
import { createHelpdeskController } from './helpdeskControllerFactory.js';

const {
  createTicket: createHrTicket,
  getDashboard: getHrHelpdeskDashboard,
  listTickets: listHrTickets,
  getTicketDetail: getHrTicketDetail,
  updateTicket: updateHrTicket,
  addTicketComment: addHrTicketComment,
  downloadTicketAttachment: downloadHrTicketAttachment,
} = createHelpdeskController({
  TicketModel: HRTicket,
  CommentModel: HRTicketComment,
  ticketPrefix: 'KB-HR-',
  routePath: '/hr-helpdesk',
  uploadFolder: 'hr-tickets',
  helpdeskLabel: 'HR Ticket',
  auditPrefix: 'HR_TICKET',
  notificationTypes: { created: 'HR_TICKET_CREATED', updated: 'HR_TICKET_UPDATED' },
  canHandleUser: canUserHandleHrTickets,
  isSpecialistEmployee: isEmployeeHrSupportAgent,
  buildNotificationEmail: buildHrTicketNotificationEmail,
  extractDomainFields: (req) => ({
    relatedPeriod: req.body.relatedPeriod || '',
    isConfidential: req.body.isConfidential === true || req.body.isConfidential === 'true',
  }),
});

export {
  createHrTicket,
  getHrHelpdeskDashboard,
  listHrTickets,
  getHrTicketDetail,
  updateHrTicket,
  addHrTicketComment,
  downloadHrTicketAttachment,
};
