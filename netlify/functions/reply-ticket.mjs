import { createHash } from 'node:crypto';
import { escapeHtml, json, parseBody, sendEmail, supabase } from './_utils.mjs';
import { errorResponse, language } from './_support-language.mjs';
import { sameOrigin, siteOrigin } from './_ticket-security.mjs';
import { requireAdmin, adminError } from '../security-core/admin.mjs';

const commandId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function transition(ticketId, key, from, to) {
  const params = new URLSearchParams({
    ticket_id: 'eq.' + ticketId, request_key: 'eq.' + key,
    delivery_state: 'eq.' + from, select: 'delivery_state',
  });
  const rows = await supabase('ticket_replies?' + params, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ delivery_state: to }),
  });
  return Array.isArray(rows) && rows.length === 1 && rows[0]?.delivery_state === to;
}

export function createHandler({ authorizeAdmin = requireAdmin } = {}) {
return async function handler(event) {
  let locale = language(event.queryStringParameters?.language);
  try { await authorizeAdmin(event, { routeId: 'admin-reply', mutation: true }); }
  catch (error) { return adminError(error); }
  if (event.httpMethod !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', locale, { Allow: 'POST' });
  if (!sameOrigin(event, { required: true })) return errorResponse(403, 'FORBIDDEN', locale);
  try {
    let body;
    try { body = parseBody(event); } catch (error) { return errorResponse(error.status || 400, 'BAD_REQUEST', locale); }
    locale = language(body.language);
    const id = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!id || id.length > 60 || message.length < 2 || message.length > 4000 ||
        (body.requestId !== undefined && (typeof body.requestId !== 'string' || !commandId.test(body.requestId)))) {
      return errorResponse(400, 'INVALID_FIELDS', locale);
    }
    // Older clients have no command ID. Collapsing identical legacy replies
    // is safer than delivering a duplicate after an ambiguous timeout.
    const command = body.requestId ? ['reply', body.requestId.toLowerCase()] : ['legacy', id, message, locale];
    const key = createHash('sha256').update(JSON.stringify(command)).digest('hex');
    const saved = await supabase('rpc/nortivo_prepare_ticket_reply', {
      method: 'POST',
      body: JSON.stringify({ p_ticket_id: id, p_request_key: key, p_message: message, p_locale: locale }),
    });
    if (saved?.state === 'missing') return errorResponse(404, 'NOT_FOUND', locale);
    if (saved?.state === 'conflict') return errorResponse(409, 'SUBMISSION_CONFLICT', locale);
    const ticket = saved?.ticket;
    if (!ticket || ticket.id !== id || !ticket.email) throw new Error('Invalid reply reservation.');
    const accepted = () => json(200, { ok: true, saved: true, delivery: 'accepted' });
    const uncertain = () => errorResponse(503, 'DELIVERY_UNCONFIRMED', locale);
    if (saved.state === 'accepted') return accepted();
    if (saved.state === 'sending' || saved.state === 'unconfirmed') return uncertain();
    if (saved.state !== 'pending') throw new Error('Unknown reply state.');

    // Only the caller with a confirmed, exclusive claim can send. After a
    // lost delivery acknowledgement no retry may claim this reply again.
    if (!await transition(ticket.id, key, 'pending', 'sending')) return uncertain();
    const supportUrl = `${siteOrigin(event)}/${locale}/support/#find`;
    const replyText = locale === 'nb'
      ? `Hei ${ticket.name},\n\n${message}\n\nSaksnummer: ${ticket.ticket_number}\nÅpne saken: ${supportUrl}\n\nNortivo Support`
      : `Hi ${ticket.name},\n\n${message}\n\nTicket: ${ticket.ticket_number}\nOpen ticket: ${supportUrl}\n\nNortivo Support`;
    let delivery = 'unconfirmed';
    try {
      const receipt = await sendEmail({
        to: ticket.email,
        subject: `Re: ${ticket.subject} · ${ticket.ticket_number}`,
        text: replyText,
        html: `<p>${escapeHtml(replyText).replace(/\n/g, '<br>')}</p>`,
      });
      if (typeof receipt?.id === 'string' && receipt.id.trim()) delivery = 'accepted';
    } catch { /* Provider acceptance is unknown, including on timeout. */ }
    try {
      if (await transition(ticket.id, key, 'sending', delivery) && delivery === 'accepted') return accepted();
    } catch { /* A lost database acknowledgement must never trigger a resend. */ }
    return uncertain();
  } catch {
    console.error('Admin reply could not be completed.');
    return errorResponse(503, 'UNAVAILABLE', locale);
  }
}
}
export const handler = createHandler();
