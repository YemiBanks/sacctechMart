import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Search, X } from 'lucide-react';
import {
  fetchAdminContactMessages,
  updateAdminContactMessageStatusRequest,
} from '../../services/adminService';
import type { ContactMessageRecord, ContactMessageStatus } from '../../types/store';
import { formatShortDate } from '../../utils/format';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

export function AdminMessagesSection() {
  const [messages, setMessages] = useState<ContactMessageRecord[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ContactMessageStatus>('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadMessages = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminContactMessages();
      setMessages(res.messages);
      setMigrationPending(res.migrationPending);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load contact messages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMessages();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.email} ${m.subject} ${m.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, search, statusFilter]);

  const handleStatusChange = async (msg: ContactMessageRecord, nextStatus: ContactMessageStatus) => {
    setUpdatingId(msg.id);
    setFeedback(null);
    try {
      const updated = await updateAdminContactMessageStatusRequest(msg.id, nextStatus);
      setMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback({
        type: 'success',
        text: `Marked inquiry from ${updated.name} as "${updated.status}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update message status.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading && messages.length === 0) {
    return <LoadingState label="Loading contact messages" />;
  }

  if (error && messages.length === 0) {
    return <ErrorState title="Unable to load messages" description={error} onRetry={loadMessages} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Contact Inquiries</h2>
        <p className="text-sm text-ink-secondary">
          Customer questions and support requests submitted via the public Contact Us page.
        </p>
      </div>

      {migrationPending && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-xs text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            Run <code>supabase/migrations/0005_admin_and_contact.sql</code> in Supabase SQL Editor
            to persist Contact Us submissions in PostgreSQL across server restarts.
          </span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 text-sm ${
            feedback.type === 'error'
              ? 'border-danger/30 bg-danger-soft text-ink'
              : 'border-success/30 bg-success-soft text-ink'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-ink-muted hover:text-ink cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <Card padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sender, email, or subject..."
              aria-label="Search contact messages"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter inquiries by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="min-h-[44px] rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No contact inquiries yet"
          description="Messages submitted from /contact will appear here for administrator review."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((msg) => (
            <Card key={msg.id} padding="md">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Mail className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      {msg.name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{msg.email}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(msg.createdAt)}</span>
                  </div>
                  <h3 className="text-base font-semibold text-ink">{msg.subject}</h3>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                    {msg.message}
                  </p>
                </div>

                <div className="shrink-0">
                  <select
                    aria-label={`Update status for ${msg.subject}`}
                    value={msg.status}
                    disabled={updatingId === msg.id}
                    onChange={(e) =>
                      void handleStatusChange(msg, e.target.value as ContactMessageStatus)
                    }
                    className="min-h-[40px] rounded-lg border border-border-strong bg-surface px-3 text-xs font-medium text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="new">New</option>
                    <option value="reviewed">Reviewed</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
