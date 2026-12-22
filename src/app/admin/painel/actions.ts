"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/server/admin";
import { withSystem } from "@/server/db";
import { extendTrial } from "@/server/modules/trial";
import { issueAdminResetToken } from "@/server/modules/email-tokens";
import { formatInTz, isDateKey, zonedDateTime } from "@/lib/time";
import type { ActionState } from "@/server/errors";

const BRT = "America/Sao_Paulo";
const input = z.union([
  z.object({ orgId: z.uuid(), days: z.number().int().min(1).max(365) }),
  z.object({ orgId: z.uuid(), until: z.string().refine(isDateKey) }),
]);

/** Equipe da Gê: estende o teste grátis de um salão por N dias ou até uma data (fim do dia, horário de Brasília). Vai para a auditoria. */
export async function extendTrialAction(raw: { orgId: string; days: number } | { orgId: string; until: string }): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Escolha quantos dias ou uma data válida." };
  const d = parsed.data;
  const ext = "days" in d ? { days: d.days } : { until: new Date(zonedDateTime(d.until, "23:59", BRT).getTime() + 59_000) };
  const r = await withSystem((tx) => extendTrial(tx, admin.userId, d.orgId, ext));
  revalidatePath("/admin/painel");
  return r.ok
    ? { ok: true, message: `Teste estendido até ${formatInTz(r.depois, BRT, { day: "2-digit", month: "2-digit", year: "numeric" })}.` }
    : { ok: false, message: r.message };
}

/** Equipe da Gê: link de redefinição de senha para mandar pelo WhatsApp quando o e-mail não chega. Uso único, 1 hora. */
export async function adminResetLinkAction(email: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const admin = await requirePlatformAdmin();
  if (!z.email().safeParse(email.trim().toLowerCase()).success) return { ok: false, message: "Esse e-mail não parece certo." };
  const token = await withSystem((tx) => issueAdminResetToken(tx, admin.userId, email));
  if (!token) return { ok: false, message: "Não há conta com esse e-mail." };
  return { ok: true, url: `${process.env.APP_URL ?? "http://localhost:3000"}/redefinir-senha?token=${token}` };
}
