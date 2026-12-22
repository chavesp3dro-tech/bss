"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionContext, requireUser, tenant } from "@/server/context";
import { withSystem } from "@/server/db";
import { audit } from "@/server/modules/audit";
import { DomainError, type ActionState } from "@/server/errors";
import { disconnectWhatsApp, requestWhatsApp } from "@/server/modules/whatsapp-connection";
import { changePassword } from "@/server/modules/password-change";
import { createSession } from "@/server/auth/session";
import { rateLimit } from "@/server/rate-limit";
import { requestAccountDeletion } from "@/server/modules/account-deletion";
import { formatInTz } from "@/lib/time";

const orgSchema = z.object({
  name: z.string().trim().min(2, "Qual é o nome do seu negócio?").max(120),
  phone: z.string().trim().max(30).optional(),
  instagram: z.string().trim().max(60).optional(),
  address: z.string().trim().max(200).optional(),
  onlineBookingEnabled: z.boolean(),
  onlineRequiresApproval: z.boolean(),
  minAdvanceMinutes: z.coerce.number().int().min(0).max(10080),
  maxAdvanceDays: z.coerce.number().int().min(1).max(365),
  slotIntervalMinutes: z.coerce.number().refine((v) => [5, 10, 15, 20, 30, 60].includes(v), "Esse intervalo não ficou certo. Confere?"),
  cancellationNoticeHours: z.coerce.number().int().min(0).max(168),
  bookingPolicyText: z.string().trim().max(2000).optional(),
});

export async function saveOrganizationAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await actionContext("settings.manage");
    const parsed = orgSchema.safeParse({
      ...Object.fromEntries(form),
      onlineBookingEnabled: form.get("onlineBookingEnabled") === "on",
      onlineRequiresApproval: form.get("onlineRequiresApproval") === "on",
    });
    if (!parsed.success) return { ok: false, message: "Dá uma olhadinha nos campos destacados.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
    const d = parsed.data;
    await tenant(ctx, async (tx) => {
      await tx`update app.organizations set name = ${d.name}, phone = ${d.phone || null}, instagram = ${d.instagram?.replace(/^@/, "") || null},
        address = ${d.address || null}, online_booking_enabled = ${d.onlineBookingEnabled}, online_requires_approval = ${d.onlineRequiresApproval},
        min_advance_minutes = ${d.minAdvanceMinutes}, max_advance_days = ${d.maxAdvanceDays}, slot_interval_minutes = ${d.slotIntervalMinutes},
        cancellation_notice_hours = ${d.cancellationNoticeHours}, booking_policy_text = ${d.bookingPolicyText || null}
        where id = ${ctx.org.id}`;
      await audit(tx, { userId: ctx.user.userId, organizationId: ctx.org.id }, "organization.settings_updated", "organization", ctx.org.id);
    });
    revalidatePath("/app", "layout");
    return { ok: true, message: "Configurações salvas." };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
}

/**
 * LGPD: registra a solicitação e avisa a equipe da Gê (aparece em /admin/painel). A exclusão efetiva é um processo
 * assistido (ver docs/SEGURANCA_LGPD.md): nada é apagado automaticamente.
 */
export async function requestAccountDeletionAction(): Promise<ActionState> {
  const ctx = await actionContext(undefined, { write: false });
  const r = await withSystem((tx) => requestAccountDeletion(tx, { userId: ctx.user.userId, organizationId: ctx.org.id }));
  if (!r.primeiroPedido)
    return { ok: true, message: `Seu pedido já estava registrado desde ${formatInTz(r.pedidoEm, ctx.org.timezone, { day: "2-digit", month: "2-digit", year: "numeric" })}. A equipe da Gê já recebeu.` };
  return { ok: true, message: "Pedido registrado e enviado à equipe da Gê. Nada é apagado antes de alguém da equipe falar com você." };
}

/** Liga/desliga as automações do WhatsApp (lembrete com confirmação e oferta de serviço extra). */
export async function saveAutomationsAction(input: { reminder: boolean; upsell: boolean }): Promise<ActionState> {
  try {
    const ctx = await actionContext("settings.manage");
    const reminder = input.reminder === true, upsell = input.upsell === true && input.reminder === true;
    await tenant(ctx, async (tx) => {
      await tx`update app.organizations set whatsapp_reminder_enabled = ${reminder}, whatsapp_upsell_enabled = ${upsell} where id = ${ctx.org.id}`;
      await audit(tx, { userId: ctx.user.userId, organizationId: ctx.org.id }, "organization.automations_updated", "organization", ctx.org.id, { reminder, upsell });
    });
    revalidatePath("/app/configuracoes");
    return { ok: true, message: reminder ? (upsell ? "Lembrete e oferta de extra ligados." : "Lembrete ligado, oferta de extra desligada.") : "Automações desligadas." };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
}

const requestSchema = z.object({
  phone: z.string().trim().refine((v) => v.replace(/\D/g, "").length >= 10 && v.replace(/\D/g, "").length <= 13, "Qual é o número do WhatsApp do negócio? Com DDD."),
});

/** O salão pede para conectar o WhatsApp: um toque, e a equipe da Gê configura junto com ele. */
export async function requestWhatsAppAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await actionContext("settings.manage");
    const parsed = requestSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, message: "Dá uma olhadinha no número.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
    await tenant(ctx, async (tx) => {
      await requestWhatsApp(tx, ctx.org.id, ctx.user.userId, parsed.data.phone);
      await audit(tx, { userId: ctx.user.userId, organizationId: ctx.org.id }, "organization.whatsapp_requested", "organization", ctx.org.id);
    });
    revalidatePath("/app/configuracoes");
    return { ok: true, message: "Pedido enviado! A equipe da Gê vai falar com você para deixar tudo pronto." };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function disconnectWhatsAppAction(): Promise<ActionState> {
  try {
    const ctx = await actionContext("settings.manage");
    await withSystem(async (tx) => {
      await disconnectWhatsApp(tx, ctx.org.id);
      await audit(tx, { userId: ctx.user.userId, organizationId: ctx.org.id }, "organization.whatsapp_disconnected", "organization", ctx.org.id);
    });
    revalidatePath("/app/configuracoes");
    return { ok: true, message: "WhatsApp desconectado. Nada mais será enviado por ele." };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
}

const changePasswordSchema = z.object({
  current: z.string().min(1, "Informe a senha atual.").max(200),
  next: z.string().min(10, "A nova senha precisa de pelo menos 10 caracteres.").max(200),
  confirm: z.string().max(200),
}).refine((v) => v.next === v.confirm, { path: ["confirm"], message: "As duas senhas novas não são iguais." })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "Escolha uma senha diferente da atual." });

/** Troca a senha de quem está logada. Derruba as outras sessões e mantém esta aberta. Funciona mesmo com o plano pausado. */
export async function changePasswordAction(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!(await rateLimit(`pwchange:${user.userId}`, 8, 3600))) return { ok: false, message: "Muitas tentativas seguidas. Espere um pouquinho e tente de novo." };
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: "Dê uma olhadinha nos campos destacados.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const done = await withSystem((tx) => changePassword(tx, user.userId, parsed.data.current, parsed.data.next));
  if (!done) return { ok: false, message: "A senha atual não confere.", fieldErrors: { current: ["A senha atual não confere."] } };
  await createSession(user.userId);
  return { ok: true, message: "Senha trocada. Os outros aparelhos conectados foram desconectados." };
}
