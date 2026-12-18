// Thin email provider interface with a console/dev driver (CLAUDE.md §Stack).
// Real provider keys are a human task. Uses Resend — same provider as the
// epc-builder / improveasy-app projects — when RESEND_API_KEY is set;
// falls back to the dev driver otherwise, same pattern as lib/sms.ts.
import { Resend } from "resend";
import { SUPPORT_EMAIL, withCompanyFooter } from "@/lib/email-layout";

// onboarding@resend.dev works with no domain setup (good for first testing);
// switch to a verified TradeSura domain address once one's added in the
// Resend dashboard (Domains → add tradesura.com → set the DNS records it
// gives you) — see .env.example.
const FROM = process.env.RESEND_FROM_EMAIL || "TradeSura <onboarding@resend.dev>";

let _resend: Resend | null = null;
function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!_resend) _resend = new Resend(key);
  return _resend;
}

// False means sendEmail only logs (dev driver) — used to decide whether a
// sign-in code may be handed back to the client for testing.
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

// Replies go to a monitored inbox, never the no-reply sending address.
// Customer emails sent on an engineer's behalf pass the engineer's own email.
const REPLY_TO = process.env.EMAIL_REPLY_TO?.trim() || SUPPORT_EMAIL;


export type EmailAttachment = { filename: string; content: Buffer; contentType: string; contentId?: string };

export type CustomerNotice = { customerId: string; planId?: string | null; kind: string };

export const NOTICE_BODY_MAX = 20_000;

export function hideLinkCodes(text: string): string {
  return text.replace(/https?:\/\/[^\s<>"')]+/g, (url) => url.replace(/([/=])[A-Za-z0-9_-]{16,}/g, "$1…"));
}

export function emailText(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, "\n")
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => `${text} (${href})`)
    .replace(/<\/?(b|strong|i|em|u|span|small|sup|sub|code)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/ +([,.;:!?])/g, "$1")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, NOTICE_BODY_MAX);
}

async function recordNotice(notice: CustomerNotice, opts: { to: string; subject: string; html: string }, status: "sent" | "not_configured" | "failed", error?: string) {
  try {
    const { prisma } = await import("@/lib/db");
    await prisma.outboundEmail.create({
      data: {
        customerId: notice.customerId,
        planId: notice.planId ?? null,
        kind: notice.kind,
        toEmail: opts.to.trim().toLowerCase(),
        subject: opts.subject.slice(0, 500),
        body: hideLinkCodes(emailText(opts.html)),
        status,
        error: error ? error.slice(0, 500) : null,
      },
    });
  } catch (err) {
    console.error("[EMAIL] notice record failed:", err);
  }
}

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string | null;
  bcc?: string | null;
  attachments?: EmailAttachment[];
  notice?: CustomerNotice;
}): Promise<boolean> {
  const resend = getResend();
  const html = withCompanyFooter(opts.html);
  const attachments = opts.attachments?.length ? opts.attachments : null;
  if (!resend) {
    console.log(
      `[EMAIL] to=${opts.to} subject="${opts.subject}"${attachments ? ` attachments=${attachments.map((a) => a.filename).join(",")}` : ""}\n${html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400)}`,
    );
    if (opts.notice) await recordNotice(opts.notice, { ...opts, html: opts.html }, "not_configured");
    return false;
  }
  let error: { message: string } | null = null;
  try {
    ({ error } = await resend.emails.send({
      from: FROM,
      to: opts.to,
      subject: opts.subject,
      html,
      replyTo: opts.replyTo?.trim() || REPLY_TO,
      ...(opts.bcc?.trim() ? { bcc: opts.bcc.trim() } : {}),
      ...(attachments ? { attachments } : {}),
    }));
  } catch (err) {
    if (opts.notice) await recordNotice(opts.notice, { ...opts, html: opts.html }, "failed", err instanceof Error ? err.message : String(err));
    throw err;
  }
  if (error) {
    console.error(`[EMAIL] Resend error sending to ${opts.to}:`, error);
    if (opts.notice) await recordNotice(opts.notice, { ...opts, html: opts.html }, "failed", error.message);
    throw new Error(`Failed to send email: ${error.message}`);
  }
  if (opts.notice) await recordNotice(opts.notice, { ...opts, html: opts.html }, "sent");
  return true;
}
