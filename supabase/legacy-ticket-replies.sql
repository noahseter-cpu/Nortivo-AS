-- Apply after schema.sql and before deploying the admin reply handler.
-- No historical reply is inferred to have been emailed.
begin;

alter table public.ticket_replies
  add column if not exists request_key text,
  add column if not exists reply_locale text check (reply_locale in ('en', 'nb')),
  add column if not exists delivery_state text check (delivery_state in ('pending', 'sending', 'accepted', 'unconfirmed'));

create unique index if not exists ticket_replies_request_key_key
  on public.ticket_replies (request_key);

-- Retry a command without re-opening a ticket that was later closed. Only
-- a new reply updates the ticket, in the same transaction as the insert.
create or replace function public.nortivo_prepare_ticket_reply(
  p_ticket_id uuid, p_request_key text, p_message text, p_locale text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  ticket public.tickets%rowtype;
  reply public.ticket_replies%rowtype;
begin
  if p_request_key is null or p_request_key !~ '^[0-9a-f]{64}$'
     or p_locale is null or p_locale not in ('en','nb')
     or p_message is null or char_length(p_message) not between 1 and 4000 then
    raise exception 'Invalid reply command';
  end if;
  select * into ticket from public.tickets where id = p_ticket_id for update;
  if not found then return jsonb_build_object('state','missing'); end if;

  insert into public.ticket_replies (ticket_id, sender, body, request_key, reply_locale, delivery_state)
  values (ticket.id, 'admin', p_message, p_request_key, p_locale, 'pending')
  on conflict (request_key) do nothing returning * into reply;
  if found then
    update public.tickets set status = 'answered', updated_at = clock_timestamp() where id = ticket.id;
  else
    select * into strict reply from public.ticket_replies where request_key = p_request_key;
    if reply.ticket_id is distinct from ticket.id or reply.body is distinct from p_message
       or reply.reply_locale is distinct from p_locale then
      return jsonb_build_object('state','conflict');
    end if;
  end if;

  return jsonb_build_object('state',reply.delivery_state, 'ticket', jsonb_build_object(
    'id',ticket.id, 'ticket_number',ticket.ticket_number, 'name',ticket.name,
    'email',ticket.email, 'subject',ticket.subject
  ));
end;
$$;

revoke all on function public.nortivo_prepare_ticket_reply(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.nortivo_prepare_ticket_reply(uuid,text,text,text) to service_role;

comment on column public.ticket_replies.delivery_state is
  'Pending means no send claimed. Sending and unconfirmed require reconciliation, never automatic resends. Accepted means provider acknowledgement only.';
notify pgrst, 'reload schema';
commit;
