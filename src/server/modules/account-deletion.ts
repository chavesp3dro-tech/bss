import type { Tx } from "@/server/db";
import { audit } from "@/server/modules/audit";

type Env = Record<string, string | undefined>;
const list = (v: string | undefined) => (v ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type AccountDeletionRequest = { userId: string; nome: string; email: string; saloes: string[]; pedidoEm: Date };

/**
 * Contas da equipe da Gê, pela mesma regra de `isPlatformAdmin` (src/server/admin.ts): PLATFORM_ADMIN_USER_IDS
 * quando existe; senão, as contas com e-mail em PLATFORM_ADMIN_EMAILS. Sem nenhuma das duas, lista vazia.
 */
export async function platformAdminUserIds(tx: Tx, env: Env = process.env): Promise<string[]> {
  const ids = list(env.PLATFORM_ADMIN_USER_IDS);
  if (ids.length > 0) return ids.filter((id) => UUID.test(id));
  const emails = list(env.PLATFORM_ADMIN_EMAILS);
  if (emails.length === 0) return [];
  const rows = await tx<{ id: string }[]>`select id from app.users where lower(email) = any(${emails}::text[])`;
  return rows.map((r) => r.id);
}

/**
 * LGPD: anota o pedido de exclusão da conta (a exclusão em si é assistida, ver docs/SEGURANCA_LGPD.md), registra
 * na auditoria e, só no primeiro pedido, avisa a equipe da Gê com uma notificação interna (no sino do painel de
 * cada administradora, no salão mais antigo dela). O pedido aparece em /admin/painel. Não envia e-mail.
 * Roda com `withSystem` (lê e escreve fora do salão de quem pediu).
 */
export async function requestAccountDeletion(
  tx: Tx, who: { userId: string; organizationId: string }, env: Env = process.env,
): Promise<{ primeiroPedido: boolean; pedidoEm: Date }> {
  const [novo] = await tx<{ deletion_requested_at: Date; full_name: string }[]>`
    update app.users set deletion_requested_at = now()
    where id = ${who.userId} and deletion_requested_at is null
    returning deletion_requested_at, full_name`;
  await audit(tx, who, "account.deletion_requested", "user", who.userId);
  if (!novo) {
    const [u] = await tx<{ deletion_requested_at: Date }[]>`select deletion_requested_at from app.users where id = ${who.userId}`;
    return { primeiroPedido: false, pedidoEm: u!.deletion_requested_at };
  }
  const admins = await platformAdminUserIds(tx, env);
  if (admins.length > 0) {
    const [org] = await tx<{ name: string }[]>`select name from app.organizations where id = ${who.organizationId}`;
    await tx`
      insert into app.notifications (organization_id, user_id, type, title, body, link)
      select distinct on (m.user_id) m.organization_id, m.user_id, 'platform.account_deletion_requested',
        'Pedido de exclusão de conta', ${`${novo.full_name}${org ? ` (${org.name})` : ""} pediu para excluir a conta.`}, '/admin/painel'
      from app.memberships m
      where m.user_id = any(${admins}::uuid[]) and m.status = 'active'
      order by m.user_id, m.created_at`;
  }
  return { primeiroPedido: true, pedidoEm: novo.deletion_requested_at };
}

/** Pedidos de exclusão em aberto, mais recentes primeiro, com os salões ativos de cada pessoa. Só a equipe vê. */
export async function listAccountDeletionRequests(tx: Tx, limit = 100): Promise<AccountDeletionRequest[]> {
  const rows = await tx<{ id: string; full_name: string; email: string; deletion_requested_at: Date; saloes: string[] }[]>`
    select u.id, u.full_name, u.email, u.deletion_requested_at,
      coalesce(array_agg(o.name order by o.name) filter (where o.id is not null), '{}') as saloes
    from app.users u
    left join app.memberships m on m.user_id = u.id and m.status = 'active'
    left join app.organizations o on o.id = m.organization_id
    where u.deletion_requested_at is not null
    group by u.id
    order by u.deletion_requested_at desc
    limit ${limit}`;
  return rows.map((r) => ({ userId: r.id, nome: r.full_name, email: r.email, saloes: r.saloes, pedidoEm: r.deletion_requested_at }));
}
