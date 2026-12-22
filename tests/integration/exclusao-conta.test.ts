import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/server/db";
import { withSystem } from "@/server/db";
import { createOrg, createUser, freshDatabase } from "../support/db";
import { listAccountDeletionRequests, platformAdminUserIds, requestAccountDeletion } from "@/server/modules/account-deletion";

let sql: Sql;
beforeAll(async () => { sql = await freshDatabase(); });
afterAll(() => sql.end());

const notificacoes = (userId: string) =>
  sql<{ organization_id: string; title: string; body: string; link: string }[]>`
    select organization_id, title, body, link from app.notifications where user_id = ${userId} and type = 'platform.account_deletion_requested'`;

describe("pedido de exclusão de conta (LGPD)", () => {
  it("grava, avisa a equipe da Gê uma vez só e aparece no painel do admin, mais recente primeiro", async () => {
    const salaoAdmin = await createOrg(sql, "Salão da Equipe");
    const a = await createOrg(sql, "Studio Ana");
    const b = await createOrg(sql, "Studio Bia");
    const env = { PLATFORM_ADMIN_USER_IDS: salaoAdmin.ownerId };

    const r1 = await withSystem((tx) => requestAccountDeletion(tx, { userId: a.ownerId, organizationId: a.orgId }, env), sql);
    expect(r1.primeiroPedido).toBe(true);
    const [u] = await sql<{ deletion_requested_at: Date | null }[]>`select deletion_requested_at from app.users where id = ${a.ownerId}`;
    expect(u!.deletion_requested_at).toBeInstanceOf(Date);

    // A administradora recebe a notificação no sino do salão dela, com link para o painel.
    const n = await notificacoes(salaoAdmin.ownerId);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ organization_id: salaoAdmin.orgId, title: "Pedido de exclusão de conta", link: "/admin/painel" });
    expect(n[0]!.body).toContain("Dona Studio Ana");
    expect(n[0]!.body).toContain("Studio Ana");
    // Quem pediu e as outras contas não recebem nada.
    expect(await notificacoes(a.ownerId)).toHaveLength(0);
    expect(await notificacoes(b.ownerId)).toHaveLength(0);

    // Pedir de novo não duplica o aviso nem muda a data do pedido.
    const r2 = await withSystem((tx) => requestAccountDeletion(tx, { userId: a.ownerId, organizationId: a.orgId }, env), sql);
    expect(r2.primeiroPedido).toBe(false);
    expect(r2.pedidoEm.getTime()).toBe(r1.pedidoEm.getTime());
    expect(await notificacoes(salaoAdmin.ownerId)).toHaveLength(1);
    const logs = await sql`select 1 from app.audit_log where action = 'account.deletion_requested' and entity_id = ${a.ownerId}`;
    expect(logs).toHaveLength(2);

    await sql`update app.users set deletion_requested_at = now() - interval '1 day' where id = ${a.ownerId}`;
    await withSystem((tx) => requestAccountDeletion(tx, { userId: b.ownerId, organizationId: b.orgId }, env), sql);

    const lista = await withSystem((tx) => listAccountDeletionRequests(tx), sql);
    expect(lista.map((p) => p.nome)).toEqual(["Dona Studio Bia", "Dona Studio Ana"]);
    const [bia, ana] = lista;
    expect(bia).toMatchObject({ userId: b.ownerId, saloes: ["Studio Bia"] });
    expect(bia!.email).toMatch(/@teste\.dev$/);
    expect(ana!.pedidoEm).toBeInstanceOf(Date);
    expect(ana!.pedidoEm.getTime()).toBeLessThan(bia!.pedidoEm.getTime());
  });

  it("sem administradora configurada, só grava (sem notificação para ninguém)", async () => {
    const c = await createOrg(sql, "Studio Cris");
    const antes = (await sql`select count(*)::int as n from app.notifications`)[0]!.n;
    const r = await withSystem((tx) => requestAccountDeletion(tx, { userId: c.ownerId, organizationId: c.orgId }, {}), sql);
    expect(r.primeiroPedido).toBe(true);
    expect((await sql`select count(*)::int as n from app.notifications`)[0]!.n).toBe(antes);
  });

  it("acha a equipe pelo código da conta ou, sem códigos, pelo e-mail", async () => {
    const admin = await createUser(sql, "Admin");
    const email = (await sql<{ email: string }[]>`select email from app.users where id = ${admin}`)[0]!.email;
    expect(await withSystem((tx) => platformAdminUserIds(tx, { PLATFORM_ADMIN_USER_IDS: ` ${admin.toUpperCase()} , nao-e-codigo` }), sql)).toEqual([admin]);
    expect(await withSystem((tx) => platformAdminUserIds(tx, { PLATFORM_ADMIN_EMAILS: email.toUpperCase() }), sql)).toEqual([admin]);
    // Com códigos configurados, a lista por e-mail não vale (mesma regra de isPlatformAdmin).
    expect(await withSystem((tx) => platformAdminUserIds(tx, { PLATFORM_ADMIN_USER_IDS: "00000000-0000-0000-0000-000000000000", PLATFORM_ADMIN_EMAILS: email }), sql))
      .toEqual(["00000000-0000-0000-0000-000000000000"]);
    expect(await withSystem((tx) => platformAdminUserIds(tx, {}), sql)).toEqual([]);
  });
});
