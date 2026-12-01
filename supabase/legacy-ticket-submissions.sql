-- Additive prerequisite for the legacy ticket retry repair. Review and apply
-- through the normal database release process BEFORE deploying that handler.
-- No existing ticket, reference, reply, access policy or private key is changed.
begin;

alter table public.tickets
  add column if not exists submission_key text,
  add column if not exists submission_fingerprint text,
  add column if not exists confirmation_sent boolean;

-- PostgreSQL's unique conflict handling serializes concurrent same-command
-- inserts. Existing tickets have NULL keys and remain unchanged.
create unique index if not exists tickets_submission_key_key
  on public.tickets (submission_key);

-- As with the existing ticket columns, these fields are private service-role
-- data under the table's existing RLS. They grant no customer access.
comment on column public.tickets.submission_key is
  'Server HMAC scoped to Nortivo legacy email ticket + owner + browser command UUID; never an access credential.';
comment on column public.tickets.submission_fingerprint is
  'Server HMAC of normalized submission fields; rejects a reused command with different content.';
comment on column public.tickets.confirmation_sent is
  'Confirmation delivery result; NULL means delivery is not yet recorded, not confirmed success.';

notify pgrst, 'reload schema';
commit;
