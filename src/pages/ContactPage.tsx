import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Mail,
  MessageSquare,
  Package,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { submitContactMessage } from '../services/contactService';
import { formatShortDate } from '../utils/format';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Textarea } from '../components/ui/Input';

export function ContactPage() {
  const { navigate } = useRouter();
  const { user, profile } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    id: string;
    createdAt: string;
    subject: string;
  } | null>(null);

  useEffect(() => {
    const profileName = [profile?.first_name, profile?.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (profileName && !name) {
      setName(profileName);
    }
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [profile, user, name, email]);

  const validate = () => {
    const errors: Record<string, string> = {};
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2 || cleanName.length > 120) {
      errors.name = 'Please enter your full name (at least 2 characters).';
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Please enter a valid email address so we can reply.';
    }
    if (cleanSubject.length < 2 || cleanSubject.length > 180) {
      errors.subject = 'Please enter a clear subject line.';
    }
    if (cleanMessage.length < 10 || cleanMessage.length > 4000) {
      errors.message = 'Please include at least 10 characters in your message.';
    }

    return errors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmitting(true);
    try {
      const res = await submitContactMessage({
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim(),
        message: message.trim(),
      });
      setSubmittedReceipt({
        id: res.id,
        createdAt: res.createdAt,
        subject: subject.trim(),
      });
      setSubject('');
      setMessage('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to send your message.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      <div className="max-w-2xl">
        <p className="text-xs font-medium tracking-wide text-ink-muted">Customer Support</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Contact SactechMart
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ink-secondary">
          Questions about hardware compatibility, warranty returns, bulk workspace orders, or an
          existing delivery? Send a message below and our team will respond directly.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Support Details Column */}
        <div className="space-y-6 lg:col-span-5">
          <Card padding="md">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-ink">
                <Mail className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Direct Support Channels</h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Hardware advice, warranty claims, and order inquiries are handled by product
                  specialists—not automated scripts.
                </p>
                <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Support Email</dt>
                    <dd className="font-medium text-ink">support@sactechmart.com</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-muted">Warranty Desk</dt>
                    <dd className="font-medium text-ink">returns@sactechmart.com</dd>
                  </div>
                </dl>
              </div>
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-ink">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Response Hours</h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Monday to Friday, 9:00 AM – 6:00 PM EST. Most inquiries receive a full reply within
                  one business day.
                </p>
              </div>
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-ink">
                <Package className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Checking an Order?</h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Include your order number (for example, SACT-100001) in your message or inspect
                  live fulfillment status from your account orders page.
                </p>
                <div className="mt-4">
                  <Button variant="outline" size="sm" onClick={() => navigate('/orders')}>
                    View Order History
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Contact Form Column */}
        <div className="lg:col-span-7">
          <Card padding="lg">
            {submittedReceipt ? (
              <div className="space-y-5 py-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-success-soft text-success">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-medium tracking-wide text-ink-muted">
                    Message Received · {formatShortDate(submittedReceipt.createdAt)}
                  </p>
                  <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
                    Thanks for reaching out
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    Your inquiry regarding{' '}
                    <span className="font-medium text-ink">“{submittedReceipt.subject}”</span> has
                    been logged securely for our team.
                  </p>
                  <p className="mt-2 font-mono text-xs text-ink-muted">
                    Reference ID: {submittedReceipt.id}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button variant="primary" size="md" onClick={() => setSubmittedReceipt(null)}>
                    Send Another Message
                  </Button>
                  <Button variant="outline" size="md" onClick={() => navigate('/shop')}>
                    Continue Shopping
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2.5">
                  <MessageSquare className="h-5 w-5 text-accent" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-ink">Send a Message</h2>
                </div>
                <p className="mt-1 text-sm text-ink-secondary">
                  All fields marked with * are required.
                </p>

                {submitError && (
                  <div
                    role="alert"
                    className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="Full Name"
                      autoComplete="name"
                      placeholder="Alex Rivera"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      error={fieldErrors.name}
                      disabled={isSubmitting}
                      required
                    />
                    <Input
                      label="Email Address"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      error={fieldErrors.email}
                      disabled={isSubmitting}
                      required
                    />
                  </div>

                  <Input
                    label="Subject"
                    placeholder="Order inquiry, compatibility question, or warranty support"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    error={fieldErrors.subject}
                    disabled={isSubmitting}
                    required
                  />

                  <Textarea
                    label="Message"
                    rows={5}
                    placeholder="Share the product name, order number (if applicable), or question details..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    error={fieldErrors.message}
                    disabled={isSubmitting}
                    required
                  />

                  <div className="pt-2">
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={isSubmitting}
                      disabled={isSubmitting}
                      leftIcon={<Send className="h-4 w-4" />}
                    >
                      {isSubmitting ? 'Sending Message...' : 'Send Message'}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
