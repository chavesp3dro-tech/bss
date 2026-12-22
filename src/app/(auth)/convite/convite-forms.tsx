"use client";
import Link from "next/link";
import { useActionState } from "react";
import { ActionForm, Checkbox, Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import { acceptAsCurrentUser, signInAndAccept, signUpAndAccept } from "./actions";

export function AcceptCurrentForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState(acceptAsCurrentUser, null);
  return (
    <ActionForm action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <p className="text-sm text-ink-soft">Você está conectada como <b className="font-semibold text-ink">{email}</b>.</p>
      <SubmitButton size="lg" pending={pending} pendingLabel="Aceitando…">Aceitar convite</SubmitButton>
    </ActionForm>
  );
}

export function InviteSignInForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState(signInAndAccept, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <p className="text-sm text-ink-soft">Você já tem conta na Gê. Entre com a sua senha para aceitar.</p>
      <Field label="E-mail" htmlFor="invite-email">
        <Input id="invite-email" type="email" value={email} readOnly disabled autoComplete="username" />
      </Field>
      <Field label="Senha" htmlFor="invite-password" error={fe?.password}>
        <Input id="invite-password" name="password" type="password" autoComplete="current-password" required autoFocus aria-invalid={!!fe?.password} />
      </Field>
      <p className="-mt-2 text-right text-sm"><Link href="/esqueci-a-senha" className="font-medium text-accent-text hover:underline">Esqueci minha senha</Link></p>
      <SubmitButton size="lg" pending={pending} pendingLabel="Entrando…">Entrar e aceitar</SubmitButton>
    </ActionForm>
  );
}

export function InviteSignUpForm({ token, email, fullName }: { token: string; email: string; fullName: string }) {
  const [state, action, pending] = useActionState(signUpAndAccept, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <p className="text-sm text-ink-soft">Crie a sua senha para entrar. É rapidinho.</p>
      <Field label="Seu nome" htmlFor="invite-name" error={fe?.fullName}>
        <Input id="invite-name" name="fullName" defaultValue={fullName} autoComplete="name" required aria-invalid={!!fe?.fullName} />
      </Field>
      <Field label="E-mail" htmlFor="invite-email" hint="É o e-mail do convite. Para usar outro, peça um convite novo.">
        <Input id="invite-email" type="email" value={email} readOnly disabled autoComplete="username" />
      </Field>
      <Field label="Senha" htmlFor="invite-password" error={fe?.password} hint="Pelo menos 10 caracteres, tá?">
        <Input id="invite-password" name="password" type="password" autoComplete="new-password" required minLength={10} aria-invalid={!!fe?.password} />
      </Field>
      <Checkbox
        name="acceptTerms"
        label={<>Li e aceito os <Link href="/termos" className="text-accent-text underline" target="_blank">termos de uso</Link> e a <Link href="/privacidade" className="text-accent-text underline" target="_blank">política de privacidade</Link>.</>}
      />
      {fe?.acceptTerms && <p role="alert" className="-mt-2 text-[13px] text-danger">{fe.acceptTerms[0]}</p>}
      <SubmitButton size="lg" pending={pending} pendingLabel="Criando sua conta…">Criar conta e aceitar</SubmitButton>
    </ActionForm>
  );
}
