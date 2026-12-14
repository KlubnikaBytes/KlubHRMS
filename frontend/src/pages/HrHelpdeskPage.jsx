import React, { useMemo } from 'react';
import HelpdeskWorkspace from '../components/HelpdeskWorkspace';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const HR_CATEGORIES = [
  'Payroll & Salary',
  'Leave & Attendance',
  'Benefits & Insurance',
  'Company Policy',
  'Documents & Letters',
  'Onboarding & Induction',
  'Appraisal & Feedback',
  'Workplace & Grievance',
  'Exit & Full-Final',
  'Other',
];

export default function HrHelpdeskPage() {
  const { isHrSupportAgent, canManageHrHelpdesk } = useAuth();

  const apiHandlers = useMemo(
    () => ({
      getDashboard: api.getHrHelpdeskDashboard,
      listTickets: api.listHrTickets,
      createTicket: api.createHrTicket,
      getTicketDetail: api.getHrTicketDetail,
      updateTicket: api.updateHrTicket,
      addTicketComment: api.addHrTicketComment,
      downloadTicketAttachment: api.downloadHrTicketAttachment,
    }),
    []
  );

  return (
    <HelpdeskWorkspace
      mode="hr"
      title="HR Helpdesk Operations Dashboard"
      subtitle="Central HR queue visible to HR, CEO, Manager, and HR Helpdesk assignees — triage, claim, clarify, and resolve employee HR queries."
      specialistBadge="HR Helpdesk Specialist"
      handlersLabel="HR Helpdesk Handlers:"
      myTicketsHeading="My HR Support Tickets"
      allTicketsHeading="All Company HR Tickets"
      raiseButtonLabel="Raise HR Ticket"
      raiseModalTitle="Raise HR Support Ticket"
      triageTitle="HR Helpdesk Triage & Resolution Controls"
      specialistTagLabel="HR Helpdesk"
      categories={HR_CATEGORIES}
      canManage={canManageHrHelpdesk}
      isSpecialist={isHrSupportAgent}
      apiHandlers={apiHandlers}
    />
  );
}
