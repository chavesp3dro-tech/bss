-- Teste grátis até o lançamento da cobrança: nenhuma conta em teste termina antes de 01/02/2027 23:59:59 (Brasília).
-- A mesma data está em src/domain/plans.ts (TRIAL_MIN_END); um teste unitário confere que as duas batem.
--
-- Só AUMENTA trial_ends_at, e só de contas em teste (status 'trialing'). Não mexe em contas ativas, com pagamento
-- pendente ou canceladas, não diminui nenhuma data e não apaga nada. Rodar de novo não muda mais nada (idempotente).
-- Cada conta estendida ganha uma linha na auditoria com a data anterior.
with alvo as (
  select organization_id, trial_ends_at as antes
  from app.subscriptions
  where status = 'trialing'
    and (trial_ends_at is null or trial_ends_at < timestamptz '2027-02-01 23:59:59-03')
  for update
),
estendidas as (
  update app.subscriptions s
     set trial_ends_at = timestamptz '2027-02-01 23:59:59-03', updated_at = now()
    from alvo
   where s.organization_id = alvo.organization_id
  returning s.organization_id
)
insert into app.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
select a.organization_id, null, 'subscription.trial_extended', 'subscription', a.organization_id::text,
       jsonb_build_object('antes', a.antes, 'depois', timestamptz '2027-02-01 23:59:59-03', 'origem', '0012_teste_ate_lancamento')
from alvo a join estendidas e on e.organization_id = a.organization_id;
