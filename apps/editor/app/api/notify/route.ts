import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { supabase } from '../../../lib/supabase'

interface Recipient { name: string; email: string }
interface MailingList {
  recipients: Recipient[]
  smtp: { host: string; port: number; secure: boolean; user: string; pass: string }
  fromName: string
  fromEmail: string
}

const EMPTY: MailingList = { recipients: [], smtp: { host: '', port: 587, secure: false, user: '', pass: '' }, fromName: 'ISB Project Tracker', fromEmail: '' }

async function readMailingList(): Promise<MailingList> {
  const { data } = await supabase.from('settings').select('value').eq('key', 'mailing-list').single()
  return (data?.value as MailingList) ?? EMPTY
}

export interface NotifyPayload {
  projectNo: string
  clientName: string
  changeType: string          // e.g. "Stage updated", "Shipment added"
  changedBy?: string
  details: Record<string, string>  // key → human-readable value
}

function buildHtml(p: NotifyPayload): string {
  const rows = Object.entries(p.details)
    .map(([k, v]) => `
      <tr>
        <td style="padding:6px 12px;font-size:13px;color:#888;width:160px;vertical-align:top;white-space:nowrap;">${k}</td>
        <td style="padding:6px 12px;font-size:13px;color:#1a1a1a;">${v}</td>
      </tr>`)
    .join('')

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:system-ui,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">

        <!-- Header -->
        <tr>
          <td style="background:#1d2535;padding:20px 28px;">
            <p style="margin:0;color:#fff;font-size:18px;font-weight:700;">ISB Project Tracker</p>
            <p style="margin:4px 0 0;color:#8899aa;font-size:12px;">Automated change notification</p>
          </td>
        </tr>

        <!-- Change badge -->
        <tr>
          <td style="padding:20px 28px 8px;">
            <span style="display:inline-block;background:#dbeafe;color:#1d4ed8;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:4px 10px;border-radius:20px;">${p.changeType}</span>
          </td>
        </tr>

        <!-- Project -->
        <tr>
          <td style="padding:4px 28px 16px;">
            <p style="margin:0;font-size:22px;font-weight:700;color:#111;">${p.clientName || 'Unknown Client'}</p>
            <p style="margin:2px 0 0;font-size:13px;color:#888;">${p.projectNo}</p>
          </td>
        </tr>

        <!-- Divider -->
        <tr><td style="padding:0 28px;"><hr style="border:none;border-top:1px solid #e5e7eb;"></td></tr>

        <!-- Details table -->
        <tr>
          <td style="padding:12px 16px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              ${rows}
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#f9fafb;padding:14px 28px;border-top:1px solid #e5e7eb;">
            <p style="margin:0;font-size:11px;color:#aaa;">
              Sent ${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              ${p.changedBy ? ` · Changed by ${p.changedBy}` : ''}
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function buildText(p: NotifyPayload): string {
  const lines = Object.entries(p.details).map(([k, v]) => `  ${k}: ${v}`)
  return [
    `ISB Project Tracker — ${p.changeType}`,
    '',
    `Project: ${p.projectNo} — ${p.clientName}`,
    '',
    ...lines,
    '',
    `Time: ${new Date().toLocaleString('en-IN')}`,
    p.changedBy ? `Changed by: ${p.changedBy}` : '',
  ].filter(Boolean).join('\n')
}

export async function POST(request: Request) {
  try {
    const payload = await request.json() as NotifyPayload
    const config = await readMailingList()

    if (!config.smtp.user || !config.smtp.pass) {
      // SMTP not configured — silently succeed so app doesn't break
      return NextResponse.json({ ok: true, skipped: true, reason: 'SMTP not configured' })
    }

    if (!config.recipients.length) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'No recipients' })
    }

    const transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    })

    const subject = `[ISB] ${payload.changeType} — ${payload.projectNo} ${payload.clientName}`
    const to = config.recipients.map((r) => `${r.name} <${r.email}>`).join(', ')

    await transporter.sendMail({
      from: `${config.fromName} <${config.fromEmail || config.smtp.user}>`,
      to,
      subject,
      html: buildHtml(payload),
      text: buildText(payload),
    })

    return NextResponse.json({ ok: true, sent: config.recipients.length })
  } catch (err) {
    console.error('notify error:', err)
    // Don't fail the caller — email is best-effort
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 200 })
  }
}
