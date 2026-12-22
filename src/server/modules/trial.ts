import type { Tx } from "@/server/db";
import { audit } from "@/server/modules/audit";
import { extendedTrialEnd, subscriptionSummary, type PlanId, type SubscriptionState, type SubscriptionSummary, type TrialExtension } from "@/domain/plans";

export type TrialAccount = {
  orgId: string; nome: string; slug: string; email: string | null; trialEndsAt: Date | null; summary: SubscriptionSummary;
};

/** Contas reais (sem as de demonstração) em teste, as que terminam primeiro no topo. Para o painel do admin. */
export async function listTrialAccounts(tx: Tx, now = new Date()): Promise<TrialAccount[]> {
  const rows = await tx<{ org_id: string; nome: string; slug: string; email: string | null; plan: PlanId; status: SubscriptionState["status"]; trial_ends_at: Date | null; grace_until: Date | null }[]>`
    select o.id as org_id, o.name as nome, o.slug, u.email, s.plan, s.status, s.trial_ends_at, s.grace_until
    from app.subscriptions s
    join app.organizations o on o.id = s.organization_id
    left join app.users u on u.id = o.created_by
    where not o.is_demo and s.status = 'trialing'
    order by s.trial_ends_at nulls first, o.name
    limit 500`;
  return rows.map((r) => ({
    orgId: r.org_id, nome: r.nome, slug: r.slug, email: r.email, trialEndsAt: r.trial_ends_at,
    summary: subscriptionSummary({ plan: r.plan, status: r.status, trialEndsAt: r.trial_ends_at, graceUntil: r.grace_until }, now),
  }));
}

export type ExtendTrialResult = { ok: true; antes: Date | null; depois: Date } | { ok: false; message: string };

/**
 * Equipe da Gê: estende o teste grátis de um salão. Só contas em teste; a data nunca diminui.
 * Fica na auditoria do salão (admin.trial_extended) com quem fez, a data anterior e a nova.
 */
export async function extendTrial(tx: Tx, adminUserId: string, orgId: string, ext: TrialExtension, now = new Date()): Promise<ExtendTrialResult> {
  const [s] = await tx<{ status: SubscriptionState["status"]; trial_ends_at: Date | null }[]>`
    select status, trial_ends_at from app.subscriptions where organization_id = ${orgId} for update`;
  if (!s) return { ok: false, message: "Salão não encontrado." };
  if (s.status !== "trialing") return { ok: false, message: "Essa conta não está em teste grátis." };
  const depois = extendedTrialEnd(s.trial_ends_at, ext, now);
  if (!depois) return { ok: false, message: "A nova data precisa ser depois do fim atual do teste (e em até um ano)." };
  await tx`update app.subscriptions set trial_ends_at = ${depois}, updated_at = now() where organization_id = ${orgId}`;
  await audit(tx, { userId: adminUserId, organizationId: orgId }, "admin.trial_extended", "subscription", orgId, {
    antes: s.trial_ends_at?.toISOString() ?? null, depois: depois.toISOString(), ...("days" in ext ? { dias: ext.days } : { ate: ext.until.toISOString() }),
  });
  return { ok: true, antes: s.trial_ends_at, depois };
}
