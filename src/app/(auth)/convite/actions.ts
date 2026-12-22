"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withSystem, pgErrorCode, PG_UNIQUE_VIOLATION } from "@/server/db";
import { hashPassword, verifyPassword, DUMMY_HASH } from "@/server/auth/password";
import { clientIp, createSession, destroySession, getSession } from "@/server/auth/session";
import { rateLimit } from "@/server/rate-limit";
import { trackEvent } from "@/server/modules/audit";
import { acceptInvitation, findInvitation, hashInviteToken, INVITE_ERRORS, inviteStateMessage } from "@/server/modules/invitations";
import { DomainError, type ActionState } from "@/server/errors";

const MUITAS = "Muitas tentativas seguidas. Espera uns minutinhos e tenta de novo.";
const tokenOf = (form: FormData) => String(form.get("token") ?? "").slice(0, 100);

/** Limite de tentativas no aceite: por IP e por convite (o token já é imprevisível; isso segura insistência e senha chutada). */
async function allowed(token: string) {
  const ip = await clientIp();
  return (await rateLimit(`invite-accept:ip:${ip}`, 30, 3600)) && (await rateLimit(`invite-accept:token:${hashInviteToken(token).slice(0, 32)}`, 10, 3600));
}

/** Convite ainda aceitável? Devolve o convite ou a mensagem para mostrar. */
async function openInvitation(token: string) {
  const inv = await withSystem((tx) => findInvitation(tx, token));
  if (!inv) return { error: INVITE_ERRORS.invalid } as const;
  if (inv.state !== "pending") return { error: inviteStateMessage(inv.state) } as const;
  return { inv } as const;
}

async function finish(userId: string, organizationId: string, viaSignup: boolean): Promise<never> {
  await withSystem((tx) => trackEvent(tx, "team.invite_accepted", organizationId, userId, { signup: viaSignup }));
  await createSession(userId, organizationId);
  redirect("/app");
}

/** Quem já está conectada (com o mesmo e-mail do convite) só confirma. */
export async function acceptAsCurrentUser(_: ActionState, form: FormData): Promise<ActionState> {
  const token = tokenOf(form);
  if (!(await allowed(token))) return { ok: false, message: MUITAS };
  const session = await getSession();
  if (!session) return { ok: false, message: "Sua sessão expirou. Entre de novo para aceitar o convite." };
  let orgId: string;
  try {
    orgId = (await withSystem((tx) => acceptInvitation(tx, token, session.userId))).organizationId;
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
  await withSystem((tx) => trackEvent(tx, "team.invite_accepted", orgId, session.userId, { signup: false }));
  // Mesma sessão, agora com o salão novo ativo.
  await withSystem((tx) => tx`update app.sessions set active_organization_id = ${orgId} where id = ${session.sessionId}`);
  redirect("/app");
}

/** Já tem conta com o e-mail do convite: entra com a senha e aceita. O e-mail vem do convite, nunca do formulário. */
export async function signInAndAccept(_: ActionState, form: FormData): Promise<ActionState> {
  const token = tokenOf(form);
  const password = String(form.get("password") ?? "");
  if (!(await allowed(token))) return { ok: false, message: MUITAS };
  const open = await openInvitation(token);
  if ("error" in open) return { ok: false, message: open.error! };
  const ip = await clientIp();
  if (!(await rateLimit(`login:ip:${ip}`, 30, 900)) || !(await rateLimit(`login:email:${open.inv.email}`, 8, 900))) return { ok: false, message: MUITAS };
  const [u] = await withSystem((tx) => tx<{ id: string; password_hash: string }[]>`select id, password_hash from app.users where lower(email) = ${open.inv.email}`);
  const ok = await verifyPassword(password, u?.password_hash ?? DUMMY_HASH);
  if (!u || !ok) return { ok: false, message: "Senha não confere. Tenta de novo?", fieldErrors: { password: ["Senha não confere."] } };
  let orgId: string;
  try {
    orgId = (await withSystem((tx) => acceptInvitation(tx, token, u.id))).organizationId;
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
  return finish(u.id, orgId, false);
}

const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Como você se chama?").max(120),
  password: z.string().min(10, "A senha precisa de pelo menos 10 caracteres.").max(200),
  acceptTerms: z.literal("on", { error: "Para continuar, é só aceitar os termos e a política de privacidade." }),
});

/** Ainda não tem conta: cria com o e-mail do convite e aceita na mesma transação (se o aceite falhar, a conta não fica criada). */
export async function signUpAndAccept(_: ActionState, form: FormData): Promise<ActionState> {
  const token = tokenOf(form);
  if (!(await allowed(token))) return { ok: false, message: MUITAS };
  const ip = await clientIp();
  if (!(await rateLimit(`signup:${ip}`, 10, 3600))) return { ok: false, message: MUITAS };
  const parsed = signupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: "Dá uma olhadinha nos campos destacados.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const open = await openInvitation(token);
  if ("error" in open) return { ok: false, message: open.error! };
  const hash = await hashPassword(parsed.data.password);
  let result: { userId: string; orgId: string };
  try {
    result = await withSystem(async (tx) => {
      const [u] = await tx<{ id: string }[]>`insert into app.users (email, password_hash, full_name) values (${open.inv.email}, ${hash}, ${parsed.data.fullName}) returning id`;
      const r = await acceptInvitation(tx, token, u!.id);
      await trackEvent(tx, "signup.completed", null, u!.id, { canal: "convite" });
      return { userId: u!.id, orgId: r.organizationId };
    });
  } catch (err) {
    if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) return { ok: false, message: "Esse e-mail já tem conta. Recarregue a página e entre com a sua senha." };
    if (err instanceof DomainError) return { ok: false, message: err.message };
    throw err;
  }
  return finish(result.userId, result.orgId, true);
}

/** Conectada com outra conta: sai e volta para o convite. */
export async function signOutForInvite(form: FormData) {
  await destroySession();
  redirect(`/convite?token=${encodeURIComponent(tokenOf(form))}`);
}
