import { getSupabaseClient } from '../lib/supabase';

export interface ContactSubmissionPayload {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export interface ContactSubmissionResponse {
  id: string;
  storage: 'supabase' | 'memory';
  createdAt: string;
}

export async function submitContactMessage(
  payload: ContactSubmissionPayload,
): Promise<ContactSubmissionResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const res = await fetch('/api/contact', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Unable to send your message. Please try again.');
  }

  return data as ContactSubmissionResponse;
}
