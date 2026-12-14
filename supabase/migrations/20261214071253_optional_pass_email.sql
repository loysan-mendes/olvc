-- Delivery is opt-in. The address and recovery code are sealed together by the server.
create table public.pass_emails (
  registration_id uuid primary key references public.registrations(id) on delete cascade,
  sealed_recipient text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'failed')),
  created_at timestamptz not null default now()
);

alter table public.pass_emails enable row level security;
revoke all on public.pass_emails from public, anon, authenticated;
grant select, insert, delete on public.pass_emails to service_role;
grant update (status) on public.pass_emails to service_role;

-- A replacement pass must never be sent to a previous recipient.
create function public.clear_pass_email() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.pass_emails where registration_id = old.id;
  return new;
end;
$$;

revoke all on function public.clear_pass_email() from public, anon, authenticated;
create trigger clear_pass_email after update of status, qr_revoked_at, qr_token_hash
  on public.registrations for each row
  when (new.status <> 'confirmed' or new.qr_revoked_at is not null
        or new.qr_token_hash is distinct from old.qr_token_hash)
  execute function public.clear_pass_email();
