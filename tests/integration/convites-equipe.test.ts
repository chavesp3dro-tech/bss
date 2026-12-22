import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/server/db";
import { withSystem } from "@/server/db";
import { addMember, asTenant, createOrg, createUser, freshDatabase } from "../support/db";
import {
  acceptInvitation, changeMemberRole, createInvitation, findInvitation, hashInviteToken, isActiveMemberEmail,
  removeMember, resendInvitation, revokeInvitation, type TeamActor,
} from "@/server/modules/invitations";
import type { Role } from "@/domain/permissions";

let sql: Sql;
let A: Awaited<ReturnType<typeof createOrg>>;
let B: Awaited<ReturnType<typeof createOrg>>;
let owner: TeamActor;
let managerId: string;
let manager: TeamActor;

beforeAll(async () => {
  sql = await freshDatabase();
  A = await createOrg(sql, "Studio Convites");
  B = await createOrg(sql, "Outro Salão");
  owner = { userId: A.ownerId, organizationId: A.orgId, role: "owner" };
  managerId = await addMember(sql, A.orgId, "manager");
  manager = { userId: managerId, organizationId: A.orgId, role: "manager" };
});
afterAll(async () => { await sql?.end(); });

const sys = <T,>(fn: Parameters<typeof withSystem<T>>[0]) => withSystem(fn, sql);
const asActor = <T,>(a: TeamActor, fn: Parameters<typeof asTenant<T>>[3]) => asTenant(sql, a.userId, a.organizationId, fn);
let seq = 0;
const email = (p = "pessoa") => `${p}${++seq}-${Date.now()}@convite.dev`;

async function userWithEmail(e: string, name = "Convidada") {
  const [u] = await sql<{ id: string }[]>`insert into app.users (email, password_hash, full_name) values (${e}, 'x', ${name}) returning id`;
  return u!.id;
}
async function newProfessional(name = "Bia Nails") {
  const [p] = await sql<{ id: string }[]>`insert into app.professionals (organization_id, display_name) values (${A.orgId}, ${name}) returning id`;
  return p!.id;
}
async function membership(userId: string, orgId = A.orgId) {
  const [m] = await sql<{ role: Role; status: string; professional_id: string | null }[]>`
    select role, status, professional_id from app.memberships where organization_id = ${orgId} and user_id = ${userId}`;
  return m ?? null;
}
const actions = async (orgId = A.orgId) =>
  (await sql<{ action: string }[]>`select action from app.audit_log where organization_id = ${orgId} order by id`).map((r) => r.action);

describe("convite da equipe", () => {
  it("a dona convida, o link vale uma vez e a pessoa ganha o papel no salão", async () => {
    const e = email("recepcao");
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Carla Recepção", email: e.toUpperCase(), role: "receptionist" }));
    expect(inv.email).toBe(e); // e-mail normalizado
    // No banco fica só o hash.
    const [row] = await sql<{ token_hash: string; expires_at: Date }[]>`select token_hash, expires_at from app.invitations where id = ${inv.id}`;
    expect(row!.token_hash).toBe(hashInviteToken(inv.token));
    expect(row!.token_hash).not.toContain(inv.token);
    expect(Math.round((row!.expires_at.getTime() - Date.now()) / 86_400_000)).toBe(7);

    const view = await sys((tx) => findInvitation(tx, inv.token));
    expect(view).toMatchObject({ organizationId: A.orgId, organizationName: "Studio Convites", role: "receptionist", state: "pending", accountExists: false });

    const u = await userWithEmail(e);
    const r = await sys((tx) => acceptInvitation(tx, inv.token, u));
    expect(r).toEqual({ organizationId: A.orgId, role: "receptionist" });
    expect(await membership(u)).toMatchObject({ role: "receptionist", status: "active" });
    expect((await sys((tx) => findInvitation(tx, inv.token)))!.state).toBe("accepted");
    // Usado: não serve de novo.
    await expect(sys((tx) => acceptInvitation(tx, inv.token, u))).rejects.toThrow(/já foi usado/);
    expect(await actions()).toEqual(expect.arrayContaining(["team.invite_created", "team.invite_accepted"]));
  });

  it("convite vencido não entra", async () => {
    const e = email("vencido");
    const t0 = new Date("2027-03-01T12:00:00Z");
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Vencida", email: e, role: "receptionist" }, t0));
    const u = await userWithEmail(e);
    const depois = new Date(t0.getTime() + 7 * 86_400_000 + 1000);
    expect((await sys((tx) => findInvitation(tx, inv.token, depois)))!.state).toBe("expired");
    await expect(sys((tx) => acceptInvitation(tx, inv.token, u, depois))).rejects.toThrow(/venceu/);
    expect(await membership(u)).toBeNull();
    // Gerar link novo renova a validade; o link antigo deixa de existir.
    const novo = await asActor(owner, (tx) => resendInvitation(tx, owner, inv.id, depois));
    expect(await sys((tx) => findInvitation(tx, inv.token))).toBeNull();
    await expect(sys((tx) => acceptInvitation(tx, inv.token, u, depois))).rejects.toThrow(/não existe/);
    await sys((tx) => acceptInvitation(tx, novo.token, u, new Date(depois.getTime() + 60_000)));
    expect((await membership(u))!.role).toBe("receptionist");
  });

  it("e-mail da conta diferente do convite: recusado", async () => {
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Dani", email: email("certo"), role: "receptionist" }));
    const outra = await userWithEmail(email("errado"));
    await expect(sys((tx) => acceptInvitation(tx, inv.token, outra))).rejects.toThrow(/outro e-mail/);
    expect(await membership(outra)).toBeNull();
    expect((await sys((tx) => findInvitation(tx, inv.token)))!.state).toBe("pending"); // continua valendo para a pessoa certa
  });

  it("cancelado não entra; token inventado também não", async () => {
    const e = email("cancelado");
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Eva", email: e, role: "receptionist" }));
    await asActor(owner, (tx) => revokeInvitation(tx, owner, inv.id));
    const u = await userWithEmail(e);
    await expect(sys((tx) => acceptInvitation(tx, inv.token, u))).rejects.toThrow(/cancelado/);
    await expect(sys((tx) => acceptInvitation(tx, "inventado", u))).rejects.toThrow(/não existe/);
    await expect(sys((tx) => acceptInvitation(tx, "", u))).rejects.toThrow(/não existe/);
    expect(await sys((tx) => findInvitation(tx, "x".repeat(200)))).toBeNull();
    expect(await actions()).toContain("team.invite_revoked");
  });

  it("dois cliques ao mesmo tempo: só um aceita", async () => {
    const e = email("duplo");
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Fê", email: e, role: "receptionist" }));
    const u = await userWithEmail(e);
    const r = await Promise.allSettled([sys((tx) => acceptInvitation(tx, inv.token, u)), sys((tx) => acceptInvitation(tx, inv.token, u))]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("convidar de novo o mesmo e-mail troca o convite em aberto (o link antigo para de valer)", async () => {
    const e = email("denovo");
    const a = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Gabi", email: e, role: "receptionist" }));
    const b = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Gabi", email: e, role: "manager" }));
    expect((await sys((tx) => findInvitation(tx, a.token)))!.state).toBe("revoked");
    const u = await userWithEmail(e);
    await sys((tx) => acceptInvitation(tx, b.token, u));
    expect((await membership(u))!.role).toBe("manager");
  });

  it("profissional: precisa ligar a um cadastro da equipe, e o acesso fica ligado a ele", async () => {
    await expect(asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Helô", email: email(), role: "professional" }))).rejects.toThrow(/Escolha de qual profissional/);
    // Profissional de outro salão não serve.
    await expect(asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Helô", email: email(), role: "professional", professionalId: B.professionalId }))).rejects.toThrow(/Não achei essa profissional/);
    // A da dona já tem acesso ligado.
    await expect(asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Helô", email: email(), role: "professional", professionalId: A.professionalId }))).rejects.toThrow(/já tem acesso/);

    const pid = await newProfessional("Helô Cílios");
    const e = email("pro");
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Helô", email: e, role: "professional", professionalId: pid }));
    const u = await userWithEmail(e);
    await sys((tx) => acceptInvitation(tx, inv.token, u));
    expect(await membership(u)).toMatchObject({ role: "professional", professional_id: pid });
    const [p] = await sql<{ user_id: string }[]>`select user_id from app.professionals where id = ${pid}`;
    expect(p!.user_id).toBe(u);
  });

  it("gerente convida recepção, mas nunca proprietária (nem pelo código, nem direto no banco)", async () => {
    const inv = await asActor(manager, (tx) => createInvitation(tx, manager, { fullName: "Iara", email: email("pela-gerente"), role: "receptionist" }));
    expect(inv.role).toBe("receptionist");
    await expect(asActor(manager, (tx) => createInvitation(tx, manager, { fullName: "Jô", email: email("dona"), role: "owner" }))).rejects.toThrow(/Só uma proprietária/);
    // RLS: mesmo pulando a regra do código, o banco recusa convite de dona feito pela gerente.
    await expect(asActor(manager, (tx) => tx`
      insert into app.invitations (organization_id, email, full_name, role, token_hash, expires_at)
      values (${A.orgId}, ${email()}, 'Jô', 'owner', ${"h" + Date.now()}, now() + interval '7 days')`)).rejects.toThrow();
    // E nem consegue cancelar/reenviar convite de dona feito pela dona.
    const dona = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Sócia", email: email("socia"), role: "owner" }));
    await expect(asActor(manager, (tx) => revokeInvitation(tx, manager, dona.id))).rejects.toThrow(/Só uma proprietária/);
    await expect(asActor(manager, (tx) => resendInvitation(tx, manager, dona.id))).rejects.toThrow(/Só uma proprietária/);
  });

  it("recepção e profissional não convidam nem enxergam convites", async () => {
    const recId = await addMember(sql, A.orgId, "receptionist");
    const rec: TeamActor = { userId: recId, organizationId: A.orgId, role: "receptionist" };
    await expect(asActor(rec, (tx) => createInvitation(tx, rec, { fullName: "Kel", email: email(), role: "receptionist" }))).rejects.toThrow(/não está liberada/);
    const rows = await asActor(rec, (tx) => tx`select id from app.invitations`);
    expect(rows).toHaveLength(0);
    // O hash do token nunca é legível pelo aplicativo, nem para a dona.
    await expect(asActor(owner, (tx) => tx`select token_hash from app.invitations limit 1`)).rejects.toThrow();
  });

  it("isolamento: a dona de outro salão não vê nem cancela convites daqui", async () => {
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Lu", email: email(), role: "receptionist" }));
    const outra: TeamActor = { userId: B.ownerId, organizationId: B.orgId, role: "owner" };
    expect(await asActor(outra, (tx) => tx`select id from app.invitations where id = ${inv.id}`)).toHaveLength(0);
    await expect(asActor(outra, (tx) => revokeInvitation(tx, outra, inv.id))).rejects.toThrow(/Não achei/);
  });

  it("já é da equipe: detectado antes de convidar; aceitar de novo não muda o acesso", async () => {
    const [u] = await sql<{ email: string }[]>`select email from app.users where id = ${managerId}`;
    expect(await sys((tx) => isActiveMemberEmail(tx, A.orgId, u!.email.toUpperCase()))).toBe(true);
    expect(await sys((tx) => isActiveMemberEmail(tx, B.orgId, u!.email))).toBe(false);
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Gerente", email: u!.email, role: "receptionist" }));
    await sys((tx) => acceptInvitation(tx, inv.token, managerId));
    expect((await membership(managerId))!.role).toBe("manager");
  });

  it("aceitar convite de outro salão: ganha o segundo salão sem perder o primeiro", async () => {
    const e = email("dois-saloes");
    const u = await userWithEmail(e);
    await sql`insert into app.memberships (organization_id, user_id, role) values (${B.orgId}, ${u}, 'receptionist')`;
    const inv = await asActor(owner, (tx) => createInvitation(tx, owner, { fullName: "Mari", email: e, role: "manager" }));
    await sys((tx) => acceptInvitation(tx, inv.token, u));
    expect((await membership(u, A.orgId))!.role).toBe("manager");
    expect((await membership(u, B.orgId))!.role).toBe("receptionist");
  });
});

describe("membros: trocar papel e remover acesso", () => {
  it("a dona troca o papel e remove; tudo vai para a auditoria", async () => {
    const u = await addMember(sql, A.orgId, "receptionist");
    await asActor(owner, (tx) => changeMemberRole(tx, owner, u, "manager"));
    expect((await membership(u))!.role).toBe("manager");
    await asActor(owner, (tx) => removeMember(tx, owner, u));
    expect(await membership(u)).toBeNull();
    expect(await actions()).toEqual(expect.arrayContaining(["team.member_role_changed", "team.member_removed"]));
  });

  it("trocar para profissional exige o cadastro da equipe; remover desliga o cadastro da conta", async () => {
    const u = await addMember(sql, A.orgId, "receptionist");
    await expect(asActor(owner, (tx) => changeMemberRole(tx, owner, u, "professional"))).rejects.toThrow(/Escolha de qual profissional/);
    const pid = await newProfessional("Nina");
    await asActor(owner, (tx) => changeMemberRole(tx, owner, u, "professional", pid));
    expect(await membership(u)).toMatchObject({ role: "professional", professional_id: pid });
    await asActor(owner, (tx) => removeMember(tx, owner, u));
    const [p] = await sql<{ user_id: string | null }[]>`select user_id from app.professionals where id = ${pid}`;
    expect(p!.user_id).toBeNull();
  });

  it("nunca remove nem rebaixa a última proprietária", async () => {
    // A dona tentando sair do próprio acesso.
    await expect(asActor(owner, (tx) => removeMember(tx, owner, A.ownerId))).rejects.toThrow(/próprio acesso/);
    // A dona rebaixando a si mesma, sendo a única.
    await expect(asActor(owner, (tx) => changeMemberRole(tx, owner, A.ownerId, "manager"))).rejects.toThrow(/pelo menos uma proprietária/);
    // Outra dona (sócia) tentando remover a única outra dona deixa o salão com uma: pode. Mas a última não.
    const socia = await createUser(sql, "Sócia");
    await sql`insert into app.memberships (organization_id, user_id, role) values (${A.orgId}, ${socia}, 'owner')`;
    const sociaActor: TeamActor = { userId: socia, organizationId: A.orgId, role: "owner" };
    await asActor(sociaActor, (tx) => changeMemberRole(tx, sociaActor, A.ownerId, "manager"));
    expect((await membership(A.ownerId))!.role).toBe("manager");
    await expect(asActor(sociaActor, (tx) => changeMemberRole(tx, sociaActor, socia, "manager"))).rejects.toThrow(/pelo menos uma proprietária/);
    // O banco também segura (trigger), mesmo sem passar pelo código.
    await expect(sql`delete from app.memberships where organization_id = ${A.orgId} and user_id = ${socia}`).rejects.toThrow(/pelo menos uma proprietária/);
    await expect(sql`update app.memberships set role = 'manager' where organization_id = ${A.orgId} and user_id = ${socia}`).rejects.toThrow(/pelo menos uma proprietária/);
    // Volta ao estado inicial.
    await asActor(sociaActor, (tx) => changeMemberRole(tx, sociaActor, A.ownerId, "owner"));
    await asActor(owner, (tx) => removeMember(tx, owner, socia));
    expect(await membership(socia)).toBeNull();
  });

  it("gerente mexe em recepção, mas não em proprietária nem promove ninguém a proprietária", async () => {
    const u = await addMember(sql, A.orgId, "receptionist");
    await expect(asActor(manager, (tx) => changeMemberRole(tx, manager, u, "owner"))).rejects.toThrow(/Só uma proprietária/);
    await expect(asActor(manager, (tx) => changeMemberRole(tx, manager, A.ownerId, "receptionist"))).rejects.toThrow(/Só uma proprietária/);
    await expect(asActor(manager, (tx) => removeMember(tx, manager, A.ownerId))).rejects.toThrow(/Só uma proprietária/);
    // RLS: direto no banco, a gerente não altera nem apaga a linha da dona.
    const r = await asActor(manager, (tx) => tx`delete from app.memberships where organization_id = ${A.orgId} and user_id = ${A.ownerId}`);
    expect(r.count).toBe(0);
    await expect(asActor(manager, (tx) => tx`update app.memberships set role = 'owner' where organization_id = ${A.orgId} and user_id = ${u}`)).rejects.toThrow();
    await asActor(manager, (tx) => removeMember(tx, manager, u));
    expect(await membership(u)).toBeNull();
  });

  it("excluir o salão inteiro continua funcionando (o trigger não trava a cascata)", async () => {
    const C = await createOrg(sql, "Salão Fechado");
    await sql`delete from app.organizations where id = ${C.orgId}`;
    expect(await membership(C.ownerId, C.orgId)).toBeNull();
  });
});
