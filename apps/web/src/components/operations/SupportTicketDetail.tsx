'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Send } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ContentCard, money, when } from '@/components/content/ContentUi';
import { OperationsStatusBadge, ageLabel } from './OperationsUi';

interface TicketMessage {
  id: string;
  authorType: string;
  authorId: string | null;
  body: string;
  attachments: unknown[];
  isInternalNote: boolean;
  createdAt: string;
}

interface TicketDetail {
  ticket: {
    id: string;
    reference: string;
    userId: string;
    userName: string;
    userEmail: string | null;
    userHandle: string;
    subject: string;
    category: string;
    priority: string;
    status: string;
    assigneeId: string | null;
    assigneeName: string | null;
    linkedType: string | null;
    linkedId: string | null;
    firstResponseAt: string | null;
    resolvedAt: string | null;
    ageHours: number;
    createdAt: string;
  };
  messages: TicketMessage[];
  linked: {
    type: string;
    label: string;
    status: string;
    amountMinor?: string;
    currency?: string;
    meta?: Record<string, unknown>;
  } | null;
  assignees: Array<{ id: string; fullName: string; email: string }>;
}

export default function SupportTicketDetail({ ticketId }: { ticketId: string }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [replyStatus, setReplyStatus] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [updateReason, setUpdateReason] = useState('');

  const query = useQuery({
    queryKey: ['operations', 'support-ticket', ticketId],
    queryFn: () => apiRequest<TicketDetail>(`/operations/support/tickets/${ticketId}`),
  });

  useEffect(() => {
    if (!query.data) return;
    setStatus(query.data.ticket.status);
    setPriority(query.data.ticket.priority);
    setAssigneeId(query.data.ticket.assigneeId ?? '');
  }, [query.data]);

  const replyMutation = useMutation({
    mutationFn: (payload: { body: string; isInternalNote: boolean; status?: string }) =>
      apiRequest(`/operations/support/tickets/${ticketId}/reply`, { method: 'POST', body: payload }),
    onSuccess: () => {
      toast.success('Reply added');
      setBody('');
      setInternal(false);
      setReplyStatus('');
      void queryClient.invalidateQueries({ queryKey: ['operations', 'support-ticket', ticketId] });
      void queryClient.invalidateQueries({ queryKey: ['operations', 'support/tickets'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { status?: string; priority?: string; assigneeId?: string | null; reason: string }) =>
      apiRequest(`/operations/support/tickets/${ticketId}`, { method: 'PATCH', body: payload }),
    onSuccess: () => {
      toast.success('Ticket updated');
      setUpdateReason('');
      void queryClient.invalidateQueries({ queryKey: ['operations', 'support-ticket', ticketId] });
      void queryClient.invalidateQueries({ queryKey: ['operations', 'support/tickets'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  if (query.isLoading) return <OverviewLoading label="Loading ticket…" />;
  if (query.isError || !query.data) {
    return (
      <div className="console-page">
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  const { ticket, messages, linked, assignees } = query.data;

  return (
    <div className="console-page">
      <PageHead
        eyebrow={`Operations · Support · ${ticket.reference}`}
        title={ticket.subject}
        subtitle={`${ticket.userName} (@${ticket.userHandle}) · ${ticket.category} · ${ageLabel(ticket.ageHours)} old`}
        actions={
          <Link href="/operations/support/tickets" className="console-btn console-btn-secondary">
            <ArrowLeft size={14} aria-hidden="true" /> Back to tickets
          </Link>
        }
      />

      <div className="ops-detail-grid">
        <div className="ops-inline-form">
          <ContentCard title="Ticket thread" subtitle={`${messages.length} message(s)`}>
            <div className="ops-thread">
              {messages.map((message) => (
                <article key={message.id} className={`ops-message ${message.isInternalNote ? 'is-internal' : ''}`}>
                  <header className="ops-message-head">
                    <span>
                      <strong>{message.isInternalNote ? 'Internal note' : message.authorType === 'admin' ? 'Support agent' : message.authorType === 'system' ? 'System' : ticket.userName}</strong>
                      {message.isInternalNote ? <span className="ops-chip" style={{ marginLeft: 8 }}>Internal</span> : null}
                    </span>
                    <span>{when(message.createdAt)}</span>
                  </header>
                  <p>{message.body}</p>
                  {message.attachments.length > 0 ? (
                    <div className="ct-row-actions" style={{ marginTop: 8 }}>
                      {message.attachments.map((item, index) => (
                        <span className="ops-chip" key={`${message.id}-${index}`}>{typeof item === 'string' ? item : JSON.stringify(item)}</span>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
            <form
              className="ops-reply-box"
              onSubmit={(event) => {
                event.preventDefault();
                void replyMutation.mutateAsync({
                  body: body.trim(),
                  isInternalNote: internal,
                  ...(!internal && replyStatus ? { status: replyStatus } : {}),
                });
              }}
            >
              <label className="ct-field">
                <span>Reply</span>
                <textarea
                  rows={4}
                  required
                  minLength={2}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder={internal ? 'Write an internal note for the team…' : 'Write a reply to the user…'}
                />
              </label>
              <div className="ops-toolbar">
                <label className="ct-checkbox-row">
                  <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} />
                  <span>Internal note (hidden from user)</span>
                </label>
                {!internal ? (
                  <label className="ct-field">
                    <span>Set status</span>
                    <select value={replyStatus} onChange={(event) => setReplyStatus(event.target.value)}>
                      <option value="">Automatic</option>
                      <option value="open">Open</option>
                      <option value="pending">Pending</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                  </label>
                ) : null}
                <button type="submit" className="console-btn console-btn-primary" disabled={replyMutation.isPending || body.trim().length < 2}>
                  <Send size={14} aria-hidden="true" /> {internal ? 'Add internal note' : 'Send reply'}
                </button>
              </div>
            </form>
          </ContentCard>
        </div>

        <div className="ops-inline-form">
          <ContentCard title="Ticket details" subtitle="Status, priority, assignee and linked record.">
            <dl className="ct-detail-list">
              <div><dt>Status</dt><dd><OperationsStatusBadge status={ticket.status} /></dd></div>
              <div><dt>Priority</dt><dd><OperationsStatusBadge status={ticket.priority} /></dd></div>
              <div><dt>Assignee</dt><dd>{ticket.assigneeName ?? 'Unassigned'}</dd></div>
              <div><dt>Opened</dt><dd>{when(ticket.createdAt)}</dd></div>
              <div><dt>First response</dt><dd>{when(ticket.firstResponseAt)}</dd></div>
              <div><dt>Resolved</dt><dd>{when(ticket.resolvedAt)}</dd></div>
              <div><dt>User</dt><dd>{ticket.userName} · {ticket.userEmail ?? 'no email'}</dd></div>
            </dl>
            <form
              className="ops-inline-form"
              style={{ marginTop: 12 }}
              onSubmit={(event) => {
                event.preventDefault();
                if (updateReason.trim().length < 2) {
                  toast.error('Enter a reason for the update.');
                  return;
                }
                void updateMutation.mutateAsync({
                  status: status || undefined,
                  priority: priority || undefined,
                  assigneeId: assigneeId ? assigneeId : null,
                  reason: updateReason.trim(),
                });
              }}
            >
              <div className="ops-form-grid">
                <label className="ct-field">
                  <span>Status</span>
                  <select value={status} onChange={(event) => setStatus(event.target.value)}>
                    {['open', 'pending', 'resolved', 'closed'].map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </label>
                <label className="ct-field">
                  <span>Priority</span>
                  <select value={priority} onChange={(event) => setPriority(event.target.value)}>
                    {['urgent', 'high', 'normal', 'low'].map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </label>
                <label className="ct-field">
                  <span>Assignee</span>
                  <select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
                    <option value="">Unassigned</option>
                    {assignees.map((admin) => <option key={admin.id} value={admin.id}>{admin.fullName}</option>)}
                  </select>
                </label>
              </div>
              <label className="ct-field">
                <span>Reason</span>
                <input value={updateReason} onChange={(event) => setUpdateReason(event.target.value)} placeholder="Why this ticket changes" required minLength={2} />
              </label>
              <button type="submit" className="console-btn console-btn-primary" disabled={updateMutation.isPending || updateReason.trim().length < 2}>
                Update ticket
              </button>
            </form>
          </ContentCard>

          <ContentCard title="Linked wallet or booking" subtitle="Linked from the ticket record.">
            {linked ? (
              <dl className="ct-detail-list">
                <div><dt>Type</dt><dd>{linked.type}</dd></div>
                <div><dt>Reference</dt><dd>{linked.label}</dd></div>
                <div><dt>Status</dt><dd><OperationsStatusBadge status={linked.status} /></dd></div>
                {linked.amountMinor ? <div><dt>Amount</dt><dd>{money(linked.amountMinor, linked.currency ?? 'NGN')}</dd></div> : null}
                {linked.meta?.eventDate ? <div><dt>Event date</dt><dd>{String(linked.meta.eventDate)}</dd></div> : null}
              </dl>
            ) : (
              <p className="ct-empty">No linked wallet or booking for this ticket.</p>
            )}
          </ContentCard>
        </div>
      </div>
    </div>
  );
}
