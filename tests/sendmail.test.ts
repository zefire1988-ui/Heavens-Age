// Tests for the password reset mail sender: Brevo first over its HTTPS API, Resend fallback, setup errors,
// timeouts and guaranteed no-throw behaviour. Fetch and console are stubbed; no network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sendMail, mailConfigured, mailSetupError, mailFromAddress
} from '../server/sendmail';

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
const realConsole = { info: console.info, warn: console.warn, error: console.error };

interface Call { url: string; init: any; body: any; }
function installFetch(handler: (url: string, init: any, body: any) => Promise<any> | any): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), init, body });
    return handler(String(url), init, body);
  }) as any;
  return calls;
}
const reply = (status: number, payload?: any): Response =>
  new Response(payload === undefined ? '' : JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });

let logs: string[] = [];
function captureConsole(): void {
  logs = [];
  const cap = (...args: any[]) => { logs.push(args.map((a) => String(a)).join(' ')); };
  console.info = cap; console.warn = cap; console.error = cap;
}
function reset(): void {
  process.env = { ...realEnv };
  for (const k of ['BREVO_API_KEY', 'RESEND_API_KEY', 'MAIL_FROM']) delete process.env[k];
  globalThis.fetch = realFetch;
  console.info = realConsole.info; console.warn = realConsole.warn; console.error = realConsole.error;
}
test.afterEach(reset);

test('Brevo first: correct HTTPS URL, api-key header, JSON shape, and no secrets in logs', async () => {
  reset();
  process.env.BREVO_API_KEY = 'brevo-secret-key';
  process.env.RESEND_API_KEY = 'resend-secret-key';
  process.env.MAIL_FROM = 'no-reply@heavens-age.example';
  captureConsole();
  const calls = installFetch(() => reply(201, { messageId: '<abc@brevo>' }));

  const res = await sendMail('player@example.com', 'Heavens Age password reset', '<p>Reset your password</p>');
  assert.deepEqual(res, { ok: true });
  assert.equal(calls.length, 1, 'only Brevo is called when it succeeds');
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['api-key'], 'brevo-secret-key');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers.Authorization, undefined, 'Brevo does not receive the Resend key');
  assert.deepEqual(calls[0].body, {
    sender: { name: 'Heavens Age', email: 'no-reply@heavens-age.example' },
    to: [{ email: 'player@example.com' }],
    subject: 'Heavens Age password reset',
    htmlContent: '<p>Reset your password</p>'
  });
  assert.ok(logs.some((l) => /Brevo/.test(l) && /sent/.test(l)), 'logs which sender was used');
  for (const l of logs) {
    assert.ok(!l.includes('brevo-secret-key') && !l.includes('resend-secret-key'), 'API keys are never logged');
  }
  assert.equal(mailConfigured(), true);
  assert.equal(mailFromAddress(), 'no-reply@heavens-age.example');
  assert.equal(mailSetupError(), null);
});

test('Resend is used when only RESEND_API_KEY is set, with the same request shape as before', async () => {
  reset();
  process.env.RESEND_API_KEY = 're_only_key';
  process.env.MAIL_FROM = 'reset@heavens-age.example';
  captureConsole();
  const calls = installFetch(() => reply(200, { id: 'email_1' }));

  const res = await sendMail('player@example.com', 'Reset', '<b>link</b>');
  assert.deepEqual(res, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_only_key');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(calls[0].body, {
    from: 'reset@heavens-age.example', to: ['player@example.com'], subject: 'Reset', html: '<b>link</b>'
  });
  assert.ok(logs.some((l) => /Resend/.test(l) && /sent/.test(l)), 'logs Resend as the sender used');
  assert.ok(!logs.some((l) => l.includes('re_only_key')), 'Resend key is never logged');
});

test('Brevo failure falls through to Resend and logs the failed sender, status and message', async () => {
  reset();
  process.env.BREVO_API_KEY = 'b_key';
  process.env.RESEND_API_KEY = 'r_key';
  process.env.MAIL_FROM = 'no-reply@heavens-age.example';
  captureConsole();
  const calls = installFetch((url) => {
    if (url.includes('brevo')) return reply(401, { message: 'Key not recognised', code: 'unauthorized' });
    return reply(200, { id: 'ok' });
  });

  const res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.deepEqual(res, { ok: true });
  assert.equal(calls.length, 2, 'Brevo first, then Resend fallback');
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[1].url, 'https://api.resend.com/emails');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer r_key');
  assert.ok(logs.some((l) => /Brevo failed \(HTTP 401\): Key not recognised/.test(l)), 'logs Brevo failure with status and message');
  assert.ok(logs.some((l) => /Resend.*fallback|sent via Resend/.test(l)), 'logs Resend fallback');
  for (const l of logs) assert.ok(!l.includes('b_key') && !l.includes('r_key') && !l.includes('<p>link</p>'), 'no keys or body in logs');
});

test('Brevo throw also falls through to Resend; both failing returns ok false without throwing', async () => {
  reset();
  process.env.BREVO_API_KEY = 'b_key';
  process.env.RESEND_API_KEY = 'r_key';
  process.env.MAIL_FROM = 'no-reply@heavens-age.example';
  captureConsole();
  let calls = installFetch((url) => {
    if (url.includes('brevo')) throw new Error('socket hang up');
    return reply(200, { id: 'ok' });
  });
  let res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.deepEqual(res, { ok: true });
  assert.equal(calls.length, 2, 'thrown Brevo still tries Resend');

  calls = installFetch((url) => {
    if (url.includes('brevo')) throw new Error('network down');
    return reply(503, { message: 'Resend unavailable' });
  });
  res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.equal(res.ok, false);
  assert.ok(res.error && /503|unavailable/i.test(res.error), 'clear error from the last failed provider');
  assert.equal(calls.length, 2);
  assert.ok(logs.some((l) => /Resend failed \(HTTP 503\): Resend unavailable/.test(l)));
});

test('no key configured gives ok false with a clear message naming both keys and MAIL_FROM, and sends nothing', async () => {
  reset();
  captureConsole();
  const calls = installFetch(() => reply(200, {}));
  assert.equal(mailConfigured(), false);
  const setup = mailSetupError();
  assert.ok(setup && /BREVO_API_KEY/.test(setup) && /RESEND_API_KEY/.test(setup) && /MAIL_FROM/.test(setup), 'setup message names both keys and MAIL_FROM');
  assert.match(setup!, /free, 300 mails a day, no card/);
  const res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.equal(res.ok, false);
  assert.equal(res.error, setup);
  assert.equal(calls.length, 0, 'no request is made without a configured sender');
});

test('MAIL_FROM missing or not a plain address is refused clearly and nothing is sent', async () => {
  reset();
  process.env.BREVO_API_KEY = 'b_key';
  captureConsole();
  const calls = installFetch(() => reply(200, {}));
  assert.equal(mailConfigured(), true, 'key alone makes mailConfigured true');
  assert.equal(mailFromAddress(), null);
  delete process.env.MAIL_FROM;
  let res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.equal(res.ok, false);
  assert.match(res.error!, /MAIL_FROM is missing or empty/);
  process.env.MAIL_FROM = '   ';
  res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.equal(res.ok, false);
  assert.match(res.error!, /MAIL_FROM is missing or empty/);
  process.env.MAIL_FROM = 'Heavens Age <no-reply@heavens-age.example>';
  res = await sendMail('player@example.com', 'Reset', '<p>link</p>');
  assert.equal(res.ok, false);
  assert.match(res.error!, /MAIL_FROM must be a plain email address/);
  assert.equal(calls.length, 0, 'never sends from an empty or invalid sender');
  assert.ok(logs.some((l) => /MAIL_FROM/.test(l)), 'MAIL_FROM problem is logged');
});

test('a hung provider call times out and a thrown call returns ok false without throwing', async () => {
  reset();
  process.env.BREVO_API_KEY = 'b_key';
  process.env.MAIL_FROM = 'no-reply@heavens-age.example';
  captureConsole();
  // A fetch that never resolves on its own; it only rejects when the abort signal fires.
  installFetch((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  const started = Date.now();
  const timed = await sendMail('player@example.com', 'Reset', '<p>link</p>', { timeoutMs: 40 });
  assert.equal(timed.ok, false);
  assert.match(timed.error!, /timed out/i);
  assert.ok(Date.now() - started < 1000, 'timeout returns quickly instead of hanging the request');
  assert.ok(logs.some((l) => /Brevo failed: timed out after 0 s/.test(l)), 'timeout is logged with the provider');
  assert.ok(timed.error!.length > 5);

  installFetch(() => { throw new TypeError('fetch failed'); });
  const thrown = await sendMail('player@example.com', 'Reset', '<p>link</p>', { timeoutMs: 40 });
  assert.equal(thrown.ok, false);
  assert.match(thrown.error!, /Could not reach the mail service/);
});

test('reset route uses the shared sender module and names both providers in the refusal', () => {
  const api = readFileSync(new URL('../server/api.ts', import.meta.url), 'utf8');
  assert.match(api, /import \{ sendMail, mailConfigured, mailSetupError \} from '\.\/sendmail'/);
  assert.ok(!/api\.resend\.com/.test(api), 'api.ts no longer has its own Resend call');
  assert.ok(!/api\.brevo\.com/.test(api), 'api.ts has no direct Brevo call');
  assert.match(api, /mailSetupError\(\)/);
  const mod = readFileSync(new URL('../server/sendmail.ts', import.meta.url), 'utf8');
  assert.match(mod, /https:\/\/api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(mod, /https:\/\/api\.resend\.com\/emails/);
  assert.match(mod, /'api-key': brevoKey/);
  assert.ok(!/nodemailer|smtp:\/\//i.test(mod), 'no SMTP or nodemailer');
  assert.ok(!/console\.\w+\([^\n]*\b(?:html|token|resetLink)\b/.test(mod), 'logs never pass the html, reset token or reset link');
});
