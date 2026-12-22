-- Convites da equipe (B3): a dona (ou a gerente, para papéis abaixo de dona) convida por link.
-- O link carrega um token aleatório; no banco fica só o hash (sha256). Uso único, com validade.
create table app.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 160),
  full_name text not null check (length(full_name) between 2 and 120),
  role app.member_role not null,
  professional_id uuid,
  token_hash text not null unique,
  expires_at timestamptz not null,
  invited_by uuid references app.users(id) on delete set null,
  last_sent_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references app.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, professional_id) references app.professionals(organization_id, id) on delete cascade
);
-- Um convite em aberto por e-mail em cada salão (convidar de novo substitui o anterior).
create unique index invitations_open_email on app.invitations (organization_id, email) where accepted_at is null and revoked_at is null;
create index invitations_org_idx on app.invitations (organization_id, created_at desc);

-- RLS: dona e gerente veem os convites do salão; só a dona mexe em convite de dona.
alter table app.invitations enable row level security;
create policy invitations_select on app.invitations for select to app_tenant
  using (app.has_org_access(organization_id) and app.has_role('owner', 'manager'));
create policy invitations_write on app.invitations for all to app_tenant
  using (app.has_org_access(organization_id) and (app.has_role('owner') or (app.has_role('manager') and role <> 'owner')))
  with check (app.has_org_access(organization_id) and (app.has_role('owner') or (app.has_role('manager') and role <> 'owner')));
-- O hash do token não é lido pelo aplicativo (só gravado); o aceite roda no contexto de sistema.
grant select (id, organization_id, email, full_name, role, professional_id, expires_at, invited_by, last_sent_at, accepted_at, accepted_by, revoked_at, created_at)
  on app.invitations to app_tenant;
grant insert, update on app.invitations to app_tenant;

-- Membros: a gerente também administra o acesso da equipe, mas nunca linhas de dona (nem cria dona).
drop policy memberships_write on app.memberships;
create policy memberships_write on app.memberships for all to app_tenant
  using (app.has_org_access(organization_id) and (app.has_role('owner') or (app.has_role('manager') and role <> 'owner')))
  with check (app.has_org_access(organization_id) and (app.has_role('owner') or (app.has_role('manager') and role <> 'owner')));

-- Nunca deixar um salão sem dona ativa (rebaixar ou remover a última). Não vale quando o salão ou a conta
-- estão sendo apagados (exclusão em cascata). SECURITY DEFINER: trava as linhas de dona sem esbarrar no RLS.
create or replace function app.keep_one_owner() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if old.role <> 'owner' or old.status <> 'active' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and new.status = 'active' and new.organization_id = old.organization_id then return new; end if;
  if not exists (select 1 from app.organizations where id = old.organization_id) then return coalesce(new, old); end if;
  if not exists (select 1 from app.users where id = old.user_id) then return coalesce(new, old); end if;
  perform 1 from app.memberships where organization_id = old.organization_id and role = 'owner' and status = 'active' for update;
  if not exists (select 1 from app.memberships where organization_id = old.organization_id and role = 'owner' and status = 'active' and id <> old.id) then
    raise exception 'O salão precisa ter pelo menos uma proprietária.' using errcode = 'P0001', hint = 'last_owner';
  end if;
  return coalesce(new, old);
end $$;
create trigger memberships_keep_one_owner before update or delete on app.memberships
  for each row execute function app.keep_one_owner();
