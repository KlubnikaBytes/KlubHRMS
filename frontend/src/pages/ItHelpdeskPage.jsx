import React, { useMemo } from 'react';
import HelpdeskWorkspace from '../components/HelpdeskWorkspace';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const IT_CATEGORIES = [
  'Laptop / Desktop',
  'Software Issue',
  'Network / Wi-Fi',
  'Email Issue',
  'Account / Login',
  'Printer / Peripheral',
  'Access Permission',
  'Hardware Failure',
  'HRMS Technical Issue',
  'Other',
];

export default function ItHelpdeskPage() {
  const { isItSupportAgent, canManageItHelpdesk } = useAuth();

  const apiHandlers = useMemo(
    () => ({
      getDashboard: api.getItHelpdeskDashboard,
      listTickets: api.listTickets,
      createTicket: api.createTicket,
      getTicketDetail: api.getTicketDetail,
      updateTicket: api.updateTicket,
      addTicketComment: api.addTicketComment,
      downloadTicketAttachment: api.downloadTicketAttachment,
    }),
    []
  );

  return (
    <HelpdeskWorkspace
      mode="it"
      title="IT Helpdesk Operations Dashboard"
      subtitle="Central IT queue visible to CEO, Manager, HR, and IT Helpdesk assignees — triage, claim, troubleshoot, and resolve company-wide requests."
      specialistBadge="IT Helpdesk Specialist"
      handlersLabel="IT Helpdesk Handlers:"
      myTicketsHeading="My IT Support Tickets"
      allTicketsHeading="All Company IT Tickets"
      raiseButtonLabel="Raise IT Ticket"
      raiseModalTitle="Raise IT Support Ticket"
      triageTitle="IT Helpdesk Triage & Resolution Controls"
      specialistTagLabel="IT Helpdesk"
      categories={IT_CATEGORIES}
      canManage={canManageItHelpdesk}
      isSpecialist={isItSupportAgent}
      apiHandlers={apiHandlers}
    />
  );
}
