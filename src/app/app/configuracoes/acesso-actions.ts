"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionContext, tenant } from "@/server/context";
import { withSystem } from "@/server/db";
import { rateLimit } from "@/server/rate-limit";
import { getEmailProvider, sendEmail } from "@/server/email";
import { teamInviteEmail } from "@/server/email-templates";
import {
  changeMemberRole, createInvitation, inviteSchema, isActiveMemberEmail, removeMember, resendInvitation, revokeInvitation, type TeamActor,
} from "@/server/modules/invitations";
import { INVITE_TTL_DAYS, inviteWhatsAppUrl } from "@/domain/invitations";
import { ROLE_LABEL, ROLES, type Role } from "@/domain/permissions";
import { DomainError, type ActionState } from "@/server/errors";

export type InviteLink = { url: string; whatsappUrl: string; email: string; fullName: string; emailed: boolean };

const fail = (err: unknown): { ok: false; message: string } => {
  if (err instanceof DomainError) return { ok: false, message: err.message };
  if (err instanceof z.ZodError) return { ok: false, message: err.issues[0]?.message ?? "Algo não ficou certinho. Confere os dados?" };
  throw err;
};

async function teamContext() {
  const ctx = await actionContext("team.manage");
  const actor: TeamActor = { userId: ctx.user.userId, organizationId: ctx.org.id, role: ctx.role };
  return { ctx, actor };
}

/** Monta o link e, se houver provedor de e-mail configurado (Resend), manda também por e-mail. Sem provedor, vale só o link. */
async function deliver(ctx: Awaited<ReturnType<typeof actionContext>>, inv: { token: string; email: string; fullName: string; role: Role }): Promise<InviteLink> {
  const url = `${process.env.APP_URL ?? "http://localhost:3000"}/convite?token=${inv.token}`;
  let emailed = false;
  const provider = getEmailProvider();
  if (provider) {
    try {
      const r = await sendEmail(teamInviteEmail(inv.email, { businessName: ctx.org.name, inviterName: ctx.user.fullName, roleLabel: ROLE_LABEL[inv.role], url, days: INVITE_TTL_DAYS }));
      emailed = r.ok && provider.name !== "dev";
    } catch { /* o link continua valendo */ }
  }
  return { url, whatsappUrl: inviteWhatsAppUrl({ name: inv.fullName, businessName: ctx.org.name, role: inv.role, url }), email: inv.email, fullName: inv.fullName, emailed };
}

export async function inviteMemberAction(_: ActionState<InviteLink>, form: FormData): Promise<ActionState<InviteLink>> {
  try {
    const { ctx, actor } = await teamContext();
    if (!(await rateLimit(`invite-create:${ctx.user.userId}`, 30, 3600))) return { ok: false, message: "Muitos convites seguidos. Espera um pouquinho e tenta de novo." };
    const parsed = inviteSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, message: "Dá uma olhadinha nos campos destacados.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
    if (await withSystem((tx) => isActiveMemberEmail(tx, ctx.org.id, parsed.data.email)))
      return { ok: false, message: "Essa pessoa já tem acesso. Para mudar o papel, use a lista da equipe.", fieldErrors: { email: ["Já tem acesso a este salão."] } };
    const inv = await tenant(ctx, (tx) => createInvitation(tx, actor, parsed.data));
    revalidatePath("/app/configuracoes");
    return { ok: true, message: "Convite criado.", data: await deliver(ctx, inv) };
  } catch (err) { return fail(err); }
}

export async function resendInviteAction(id: string): Promise<ActionState<InviteLink>> {
  try {
    const { ctx, actor } = await teamContext();
    if (!(await rateLimit(`invite-create:${ctx.user.userId}`, 30, 3600))) return { ok: false, message: "Muitos convites seguidos. Espera um pouquinho e tenta de novo." };
    const inv = await tenant(ctx, (tx) => resendInvitation(tx, actor, z.uuid().parse(id)));
    revalidatePath("/app/configuracoes");
    return { ok: true, message: "Link novo gerado. O anterior não vale mais.", data: await deliver(ctx, inv) };
  } catch (err) { return fail(err); }
}

export async function revokeInviteAction(id: string): Promise<ActionState> {
  try {
    const { ctx, actor } = await teamContext();
    await tenant(ctx, (tx) => revokeInvitation(tx, actor, z.uuid().parse(id)));
    revalidatePath("/app/configuracoes");
    return { ok: true, message: "Convite cancelado. O link não funciona mais." };
  } catch (err) { return fail(err); }
}

export async function changeMemberRoleAction(userId: string, role: string, professionalId: string | null): Promise<ActionState> {
  try {
    const { ctx, actor } = await teamContext();
    const r = z.enum(ROLES).parse(role);
    await tenant(ctx, (tx) => changeMemberRole(tx, actor, z.uuid().parse(userId), r, professionalId ? z.uuid().parse(professionalId) : null));
    revalidatePath("/app", "layout");
    return { ok: true, message: `Papel alterado para ${ROLE_LABEL[r]}.` };
  } catch (err) { return fail(err); }
}

export async function removeMemberAction(userId: string): Promise<ActionState> {
  try {
    const { ctx, actor } = await teamContext();
    await tenant(ctx, (tx) => removeMember(tx, actor, z.uuid().parse(userId)));
    revalidatePath("/app", "layout");
    return { ok: true, message: "Acesso removido. O histórico continua guardado." };
  } catch (err) { return fail(err); }
}
