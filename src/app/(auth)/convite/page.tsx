import type { Metadata } from "next";
import Link from "next/link";
import { withSystem } from "@/server/db";
import { getSession } from "@/server/auth/session";
import { findInvitation, INVITE_ERRORS, inviteStateMessage } from "@/server/modules/invitations";
import { ROLE_LABEL } from "@/domain/permissions";
import { ROLE_HINT } from "@/domain/invitations";
import { AcceptCurrentForm, InviteSignInForm, InviteSignUpForm } from "./convite-forms";
import { signOutForInvite } from "./actions";

// Sem indexação e sem enviar o endereço (com o token) para outros sites.
export const metadata: Metadata = { title: "Convite para a equipe", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const inv = await withSystem((tx) => findInvitation(tx, token));
  const session = await getSession();

  if (!inv || inv.state !== "pending") {
    const msg = !inv ? INVITE_ERRORS.invalid : inviteStateMessage(inv.state as Exclude<typeof inv.state, "pending">);
    return (
      <>
        <h1 className="font-serif text-3xl font-semibold">Convite indisponível</h1>
        <span aria-hidden className="gold-rule mt-2" />
        <p className="mt-3 mb-6 text-sm text-ink-soft">{msg}</p>
        <Link href={session ? "/app" : "/entrar"} className="font-medium text-accent-text hover:underline">{session ? "Ir para o painel" : "Entrar na Gê"}</Link>
      </>
    );
  }

  const sameEmail = session && session.email.toLowerCase().trim() === inv.email;
  return (
    <>
      <h1 className="font-serif text-3xl font-semibold">Você foi convidada</h1>
      <span aria-hidden className="gold-rule mt-2" />
      <p className="mt-2 text-sm text-ink-soft">
        Para fazer parte da equipe do <b className="font-semibold text-ink">{inv.organizationName}</b> na Gê como <b className="font-semibold text-ink">{ROLE_LABEL[inv.role]}</b>.
      </p>
      <p className="mt-1 mb-6 text-[13px] text-muted">{ROLE_HINT[inv.role]}</p>

      {session ? (
        sameEmail ? (
          <AcceptCurrentForm token={token} email={inv.email} />
        ) : (
          <div className="flex flex-col gap-4">
            <p role="alert" className="rounded-[10px] border border-danger-border bg-st-noshow-bg px-3 py-2.5 text-sm text-danger">
              Você está conectada como <b>{session.email}</b>, mas o convite é para <b>{inv.email}</b>. Saia e entre com a conta do e-mail convidado.
            </p>
            <form action={signOutForInvite}>
              <input type="hidden" name="token" value={token} />
              <button type="submit" className="h-12 w-full rounded-[14px] border border-line bg-surface text-[15px] font-medium text-ink hover:bg-sunken">Sair e continuar com o convite</button>
            </form>
          </div>
        )
      ) : inv.accountExists ? (
        <InviteSignInForm token={token} email={inv.email} />
      ) : (
        <InviteSignUpForm token={token} email={inv.email} fullName={inv.fullName} />
      )}
    </>
  );
}
