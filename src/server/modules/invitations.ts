import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "@/server/db";
import { DomainError } from "@/server/errors";
import { audit } from "@/server/modules/audit";
import { ROLES, type Role } from "@/domain/permissions";
import { INVITE_TTL_DAYS, canAssignRole, canManageRole, inviteState, type InviteState } from "@/domain/invitations";

/** Quem está agindo no salão (contexto de tenant). */
export type TeamActor = { userId: string; organizationId: string; role: Role };

const TTL_MS = INVITE_TTL_DAYS * 86_400_000;
export const hashInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

export const inviteSchema = z.object({
  fullName: z.string().trim().min(2, "Como ela se chama?").max(120),
  email: z.string().trim().toLowerCase().pipe(z.email("Esse e-mail não parece certo. Confere?").max(160, "E-mail longo demais.")),
  role: z.enum(ROLES, { error: "Escolha o papel." }),
  professionalId: z.union([z.uuid(), z.literal("")]).nullish().transform((v) => v || null),
});
export type InviteInput = z.input<typeof inviteSchema>;

const NAO_PODE_DONA = "Só uma proprietária pode dar (ou mexer em) acesso de proprietária.";
const SEM_PERMISSAO = "Essa ação não está liberada para o seu perfil.";

function assertAssign(actor: TeamActor, role: Role) {
  if (!canAssignRole(actor.role, role)) throw new DomainError(role === "owner" ? NAO_PODE_DONA : SEM_PERMISSAO, "forbidden");
}
function assertManage(actor: TeamActor, current: Role) {
  if (!canManageRole(actor.role, current)) throw new DomainError(current === "owner" ? NAO_PODE_DONA : SEM_PERMISSAO, "forbidden");
}

/** Profissional precisa estar ligada a um cadastro da equipe (é o que define a agenda que ela enxerga). */
async function checkProfessional(tx: Tx, orgId: string, role: Role, professionalId: string | null, exceptUserId?: string) {
  if (role === "professional" && !professionalId)
    throw new DomainError("Escolha de qual profissional da equipe é esse acesso (é a agenda que ela vai ver).", "professional_required");
  if (!professionalId) return;
  const [p] = await tx<{ id: string }[]>`select id from app.professionals where organization_id = ${orgId} and id = ${professionalId}`;
  if (!p) throw new DomainError("Não achei essa profissional na sua equipe.", "professional_not_found");
  const [taken] = await tx<{ user_id: string }[]>`
    select user_id from app.memberships where organization_id = ${orgId} and professional_id = ${professionalId} and status = 'active'
      and user_id is distinct from ${exceptUserId ?? null}::uuid`;
  if (taken) throw new DomainError("Essa profissional já tem acesso ligado a outra conta.", "professional_taken");
}

/** Contexto de sistema: o e-mail já é de alguém com acesso ativo neste salão? (a tabela de contas não é visível ao tenant) */
export async function isActiveMemberEmail(tx: Tx, orgId: string, email: string): Promise<boolean> {
  const [r] = await tx`
    select 1 from app.memberships m join app.users u on u.id = m.user_id
    where m.organization_id = ${orgId} and m.status = 'active' and lower(u.email) = ${email.toLowerCase().trim()}`;
  return !!r;
}

/**
 * Cria o convite (contexto de tenant, com RLS). Devolve o token puro: ele só existe aqui, no link e no e-mail.
 * Se já havia convite em aberto para o mesmo e-mail, o anterior é cancelado (o link antigo deixa de valer).
 */
export async function createInvitation(tx: Tx, actor: TeamActor, raw: InviteInput, now = new Date()) {
  const input = inviteSchema.parse(raw);
  assertAssign(actor, input.role);
  await checkProfessional(tx, actor.organizationId, input.role, input.professionalId);
  const [open] = await tx<{ id: string; role: Role }[]>`
    select id, role from app.invitations where organization_id = ${actor.organizationId} and email = ${input.email}
      and accepted_at is null and revoked_at is null`;
  if (open) {
    assertManage(actor, open.role);
    await tx`update app.invitations set revoked_at = ${now} where id = ${open.id}`;
  }
  const token = newToken();
  const [inv] = await tx<{ id: string }[]>`
    insert into app.invitations (organization_id, email, full_name, role, professional_id, token_hash, expires_at, invited_by, last_sent_at)
    values (${actor.organizationId}, ${input.email}, ${input.fullName}, ${input.role}, ${input.professionalId}, ${hashInviteToken(token)},
            ${new Date(now.getTime() + TTL_MS)}, ${actor.userId}, ${now})
    returning id`;
  await audit(tx, actor, "team.invite_created", "invitation", inv!.id, { role: input.role, replaced: !!open });
  return { id: inv!.id, token, email: input.email, fullName: input.fullName, role: input.role };
}

async function loadOpen(tx: Tx, actor: TeamActor, id: string) {
  const [inv] = await tx<{ id: string; email: string; full_name: string; role: Role; accepted_at: Date | null; revoked_at: Date | null }[]>`
    select id, email, full_name, role, accepted_at, revoked_at from app.invitations where organization_id = ${actor.organizationId} and id = ${id}`;
  if (!inv) throw new DomainError("Não achei esse convite.", "not_found");
  if (inv.accepted_at) throw new DomainError("Esse convite já foi aceito.", "used");
  if (inv.revoked_at) throw new DomainError("Esse convite foi cancelado.", "revoked");
  assertManage(actor, inv.role);
  return inv;
}

/** Gera um link novo para o mesmo convite (o anterior para de funcionar) e renova a validade. Serve também para convite vencido. */
export async function resendInvitation(tx: Tx, actor: TeamActor, id: string, now = new Date()) {
  const inv = await loadOpen(tx, actor, id);
  const token = newToken();
  await tx`update app.invitations set token_hash = ${hashInviteToken(token)}, expires_at = ${new Date(now.getTime() + TTL_MS)}, last_sent_at = ${now}
           where id = ${id}`;
  await audit(tx, actor, "team.invite_resent", "invitation", id, { role: inv.role });
  return { id, token, email: inv.email, fullName: inv.full_name, role: inv.role };
}

export async function revokeInvitation(tx: Tx, actor: TeamActor, id: string, now = new Date()) {
  const inv = await loadOpen(tx, actor, id);
  await tx`update app.invitations set revoked_at = ${now} where id = ${id}`;
  await audit(tx, actor, "team.invite_revoked", "invitation", id, { role: inv.role });
}

export type InvitationView = {
  id: string; organizationId: string; organizationName: string; email: string; fullName: string; role: Role;
  state: InviteState; accountExists: boolean;
};

/** Contexto de sistema: o que a página do convite precisa mostrar (sem gastar o convite). */
export async function findInvitation(tx: Tx, token: string, now = new Date()): Promise<InvitationView | null> {
  if (!token || token.length > 100) return null;
  const [r] = await tx<{ id: string; organization_id: string; name: string; email: string; full_name: string; role: Role; expires_at: Date; accepted_at: Date | null; revoked_at: Date | null; account: boolean }[]>`
    select i.id, i.organization_id, o.name, i.email, i.full_name, i.role, i.expires_at, i.accepted_at, i.revoked_at,
      exists (select 1 from app.users u where lower(u.email) = i.email) as account
    from app.invitations i join app.organizations o on o.id = i.organization_id
    where i.token_hash = ${hashInviteToken(token)}`;
  if (!r) return null;
  return {
    id: r.id, organizationId: r.organization_id, organizationName: r.name, email: r.email, fullName: r.full_name, role: r.role,
    state: inviteState(r, now), accountExists: r.account,
  };
}

export const INVITE_ERRORS = {
  invalid: "Esse link de convite não existe. Confira se copiou o endereço inteiro.",
  expired: "Esse convite venceu. Peça para quem convidou mandar um link novo.",
  used: "Esse convite já foi usado. Se a conta é sua, é só entrar.",
  revoked: "Esse convite foi cancelado. Fale com quem convidou.",
  email: "Esse convite foi feito para outro e-mail. Entre com a conta do e-mail convidado.",
} as const;

/** Mensagem para um convite que não pode mais ser aceito. */
export function inviteStateMessage(state: Exclude<InviteState, "pending">): string {
  return INVITE_ERRORS[state === "accepted" ? "used" : state];
}

/**
 * Contexto de sistema (quem aceita ainda não é membro). Uso único e atômico: trava a linha do convite.
 * O e-mail da conta tem de ser o mesmo do convite. Devolve o salão em que ela ganhou acesso.
 */
export async function acceptInvitation(tx: Tx, token: string, userId: string, now = new Date()): Promise<{ organizationId: string; role: Role }> {
  if (!token || token.length > 100) throw new DomainError(INVITE_ERRORS.invalid, "invalid");
  const [inv] = await tx<{ id: string; organization_id: string; email: string; role: Role; professional_id: string | null; expires_at: Date; accepted_at: Date | null; revoked_at: Date | null }[]>`
    select id, organization_id, email, role, professional_id, expires_at, accepted_at, revoked_at
    from app.invitations where token_hash = ${hashInviteToken(token)} for update`;
  if (!inv) throw new DomainError(INVITE_ERRORS.invalid, "invalid");
  const state = inviteState(inv, now);
  if (state === "accepted") throw new DomainError(INVITE_ERRORS.used, "used");
  if (state === "revoked") throw new DomainError(INVITE_ERRORS.revoked, "revoked");
  if (state === "expired") throw new DomainError(INVITE_ERRORS.expired, "expired");
  const [user] = await tx<{ email: string }[]>`select email from app.users where id = ${userId}`;
  if (!user || user.email.toLowerCase().trim() !== inv.email) throw new DomainError(INVITE_ERRORS.email, "email_mismatch");

  const [existing] = await tx<{ role: Role; status: string }[]>`
    select role, status from app.memberships where organization_id = ${inv.organization_id} and user_id = ${userId}`;
  if (existing?.status === "active") {
    // Já tem acesso: o convite é dado por usado e o acesso atual fica como está (para trocar o papel, use a lista de membros).
    await tx`update app.invitations set accepted_at = ${now}, accepted_by = ${userId} where id = ${inv.id}`;
    await audit(tx, { userId, organizationId: inv.organization_id }, "team.invite_accepted", "invitation", inv.id, { role: existing.role, alreadyMember: true });
    return { organizationId: inv.organization_id, role: existing.role };
  }
  await checkProfessional(tx, inv.organization_id, inv.role, inv.professional_id, userId);
  await tx`
    insert into app.memberships (organization_id, user_id, role, status, professional_id)
    values (${inv.organization_id}, ${userId}, ${inv.role}, 'active', ${inv.professional_id})
    on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active', professional_id = excluded.professional_id`;
  if (inv.professional_id)
    await tx`update app.professionals set user_id = ${userId} where organization_id = ${inv.organization_id} and id = ${inv.professional_id}`;
  await tx`update app.invitations set accepted_at = ${now}, accepted_by = ${userId} where id = ${inv.id}`;
  await audit(tx, { userId, organizationId: inv.organization_id }, "team.invite_accepted", "invitation", inv.id, { role: inv.role });
  return { organizationId: inv.organization_id, role: inv.role };
}

function lastOwnerError(err: unknown): never {
  if (typeof err === "object" && err !== null && "hint" in err && (err as { hint?: string }).hint === "last_owner")
    throw new DomainError("O salão precisa ter pelo menos uma proprietária. Dê esse papel a outra pessoa antes.", "last_owner");
  throw err;
}

async function loadMember(tx: Tx, actor: TeamActor, memberUserId: string) {
  const [m] = await tx<{ id: string; role: Role; professional_id: string | null }[]>`
    select id, role, professional_id from app.memberships where organization_id = ${actor.organizationId} and user_id = ${memberUserId} and status = 'active'`;
  if (!m) throw new DomainError("Não achei essa pessoa na equipe.", "not_found");
  assertManage(actor, m.role);
  return m;
}

async function ownersOtherThan(tx: Tx, orgId: string, userId: string) {
  const [r] = await tx<{ n: number }[]>`
    select count(*)::int as n from app.memberships where organization_id = ${orgId} and role = 'owner' and status = 'active' and user_id <> ${userId}`;
  return r!.n;
}

/** Troca o papel de alguém da equipe (contexto de tenant). Nunca deixa o salão sem proprietária. */
export async function changeMemberRole(tx: Tx, actor: TeamActor, memberUserId: string, role: Role, professionalId: string | null = null) {
  const m = await loadMember(tx, actor, memberUserId);
  assertAssign(actor, role);
  const pid = professionalId ?? m.professional_id;
  await checkProfessional(tx, actor.organizationId, role, pid, memberUserId);
  if (m.role === "owner" && role !== "owner" && (await ownersOtherThan(tx, actor.organizationId, memberUserId)) === 0)
    throw new DomainError("O salão precisa ter pelo menos uma proprietária. Dê esse papel a outra pessoa antes.", "last_owner");
  try {
    await tx`update app.memberships set role = ${role}, professional_id = ${pid} where id = ${m.id}`;
  } catch (err) { lastOwnerError(err); }
  if (pid && pid !== m.professional_id)
    await tx`update app.professionals set user_id = ${memberUserId} where organization_id = ${actor.organizationId} and id = ${pid}`;
  await audit(tx, actor, "team.member_role_changed", "membership", m.id, { userId: memberUserId, from: m.role, to: role });
}

/** Tira o acesso de alguém ao salão (contexto de tenant). Os dados e o histórico continuam; o cadastro de profissional fica. */
export async function removeMember(tx: Tx, actor: TeamActor, memberUserId: string) {
  if (memberUserId === actor.userId) throw new DomainError("Você não pode tirar o seu próprio acesso por aqui.", "self");
  const m = await loadMember(tx, actor, memberUserId);
  if (m.role === "owner" && (await ownersOtherThan(tx, actor.organizationId, memberUserId)) === 0)
    throw new DomainError("O salão precisa ter pelo menos uma proprietária.", "last_owner");
  try {
    await tx`delete from app.memberships where id = ${m.id}`;
  } catch (err) { lastOwnerError(err); }
  if (m.professional_id)
    await tx`update app.professionals set user_id = null where organization_id = ${actor.organizationId} and id = ${m.professional_id} and user_id = ${memberUserId}`;
  await audit(tx, actor, "team.member_removed", "membership", m.id, { userId: memberUserId, role: m.role });
}
