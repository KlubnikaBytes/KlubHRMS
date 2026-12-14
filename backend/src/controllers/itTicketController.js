import ITTicket from '../models/ITTicket.js';
import ITTicketComment from '../models/ITTicketComment.js';
import { buildTicketNotificationEmail } from '../services/emailService.js';
import { canUserHandleItTickets, isEmployeeItSupportAgent } from '../utils/itHelpdeskHelper.js';
import { createHelpdeskController } from './helpdeskControllerFactory.js';

const {
  createTicket,
  getDashboard: getItHelpdeskDashboard,
  listTickets,
  getTicketDetail,
  updateTicket,
  addTicketComment,
  downloadTicketAttachment,
} = createHelpdeskController({
  TicketModel: ITTicket,
  CommentModel: ITTicketComment,
  ticketPrefix: 'KB-IT-',
  routePath: '/it-helpdesk',
  uploadFolder: 'tickets',
  helpdeskLabel: 'IT Ticket',
  auditPrefix: 'IT_TICKET',
  notificationTypes: { created: 'IT_TICKET_CREATED', updated: 'IT_TICKET_UPDATED' },
  canHandleUser: canUserHandleItTickets,
  isSpecialistEmployee: isEmployeeItSupportAgent,
  buildNotificationEmail: buildTicketNotificationEmail,
  extractDomainFields: (req) => ({
    affectedDevice: req.body.affectedDevice || '',
    deviceName: req.body.deviceName || '',
    operatingSystem: req.body.operatingSystem || '',
    issueStartedAt: req.body.issueStartedAt || '',
  }),
});

export {
  createTicket,
  getItHelpdeskDashboard,
  listTickets,
  getTicketDetail,
  updateTicket,
  addTicketComment,
  downloadTicketAttachment,
};
