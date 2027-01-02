// Password reset mail sender. Brevo first (free plan, HTTPS API, no card), Resend as fallback.
// Render's free plan blocks outbound SMTP ports, so both providers are called over HTTPS only (never SMTP).
export interface SendMailResult { ok: boolean; error?: string; }
export interface SendMailOptions { timeoutMs?: number; fetchImpl?: typeof fetch; }

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_TIMEOUT_MS = 10_000;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const envValue = (name: string): string => String(process.env[name] ?? '').trim();

/** True when at least one mail provider key is set. MAIL_FROM is checked separately before sending. */
export const mailConfigured = (): boolean => !!envValue('BREVO_API_KEY') || !!envValue('RESEND_API_KEY');

/** A plain sender address from MAIL_FROM, or null when it is missing, empty or not a plain address. */
export function mailFromAddress(): string | null {
  const from = envValue('MAIL_FROM');
  return EMAIL_RE.test(from) ? from : null;
}

/** Clear setup message for the reset route and logs. Names both providers and MAIL_FROM. */
export function mailSetupError(): string | null {
  const brevo = envValue('BREVO_API_KEY');
  const resend = envValue('RESEND_API_KEY');
  const from = envValue('MAIL_FROM');
  if (!brevo && !resend) {
    return 'Email is not set up yet on this server, so no password reset link can be sent. Set BREVO_API_KEY (free, 300 mails a day, no card) or RESEND_API_KEY, plus MAIL_FROM (a plain sender address, for example no-reply@your-domain.com).';
  }
  if (!from) {
    return 'Email is not set up yet on this server: MAIL_FROM is missing or empty. Set MAIL_FROM to a plain sender address (for example no-reply@your-domain.com).';
  }
  if (!EMAIL_RE.test(from)) {
    return 'Email is not set up yet on this server: MAIL_FROM must be a plain email address (for example no-reply@your-domain.com), not a display name.';
  }
  return null;
}

interface PostResult { ok: boolean; status: number; message: string; timedOut: boolean; }

/** POST JSON with a hard timeout. Never throws: failures come back as a structured result. */
async function postJson(
  url: string, headers: Record<string, string>, payload: unknown, timeoutMs: number, fetchImpl: typeof fetch
): Promise<PostResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    const status = typeof r.status === 'number' ? r.status : (r.ok ? 200 : 0);
    let message = '';
    try {
      const text = await r.text();
      if (text) {
        try {
          const body = JSON.parse(text);
          message = String(body?.message ?? body?.error?.message ?? body?.error ?? body?.code ?? '').slice(0, 300);
        } catch {
          message = text.replace(/\s+/g, ' ').trim().slice(0, 200);
        }
      }
    } catch { /* body could not be read; status is enough */ }
    return { ok: status >= 200 && status < 300, status, message, timedOut: false };
  } catch (e: any) {
    if (ctrl.signal.aborted || e?.name === 'AbortError') {
      return { ok: false, status: 0, message: `timed out after ${Math.round(timeoutMs / 1000)} s`, timedOut: true };
    }
    return { ok: false, status: 0, message: 'could not reach the mail service', timedOut: false };
  } finally {
    clearTimeout(timer);
  }
}

function describe(provider: string, r: PostResult): string {
  if (r.status > 0) return r.message ? `${provider} failed (HTTP ${r.status}): ${r.message}` : `${provider} failed (HTTP ${r.status})`;
  return r.message ? `${provider} failed: ${r.message}` : `${provider} failed`;
}

function errorText(r: PostResult): string {
  if (r.timedOut) return `The mail service ${r.message}.`;
  if (r.status > 0) return r.message ? `The mail service refused the message (HTTP ${r.status}): ${r.message}` : `The mail service returned HTTP ${r.status}.`;
  return 'Could not reach the mail service.';
}

/**
 * Sends one HTML mail. Brevo first when BREVO_API_KEY is set; if Brevo is missing, fails or throws, Resend is tried
 * when RESEND_API_KEY is set. Never throws and never logs keys, reset tokens or links.
 */
export async function sendMail(to: string, subject: string, html: string, opts: SendMailOptions = {}): Promise<SendMailResult> {
  const setup = mailSetupError();
  if (setup) {
    console.warn('[mail] not sent:', setup);
    return { ok: false, error: setup };
  }
  const from = mailFromAddress()!;
  const brevoKey = envValue('BREVO_API_KEY');
  const resendKey = envValue('RESEND_API_KEY');
  const timeoutMs = Math.max(5, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;

  let lastFailure: PostResult | null = null;
  let lastProvider = '';

  if (brevoKey) {
    const r = await postJson(BREVO_URL, { 'api-key': brevoKey }, {
      sender: { name: 'Heavens Age', email: from },
      to: [{ email: to }],
      subject,
      htmlContent: html
    }, timeoutMs, fetchImpl);
    if (r.ok) {
      console.info('[mail] sent via Brevo');
      return { ok: true };
    }
    lastFailure = r; lastProvider = 'Brevo';
    console.warn(`[mail] ${describe('Brevo', r)}${resendKey ? '; trying Resend fallback' : ''}`);
  }

  if (resendKey) {
    const r = await postJson(RESEND_URL, { Authorization: `Bearer ${resendKey}` }, {
      from,
      to: [to],
      subject,
      html
    }, timeoutMs, fetchImpl);
    if (r.ok) {
      console.info(brevoKey ? '[mail] sent via Resend (fallback)' : '[mail] sent via Resend');
      return { ok: true };
    }
    lastFailure = r; lastProvider = 'Resend';
    console.warn(`[mail] ${describe('Resend', r)}`);
  }

  if (!lastFailure) {
    const msg = 'Email is not set up yet on this server. Set BREVO_API_KEY (free, 300 mails a day, no card) or RESEND_API_KEY, plus MAIL_FROM.';
    console.warn('[mail] not sent:', msg);
    return { ok: false, error: msg };
  }
  const error = errorText(lastFailure);
  console.warn(`[mail] all senders failed; last sender was ${lastProvider}`);
  return { ok: false, error };
}
