"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { copyText } from "@/lib/clipboard";
import { adminResetLinkAction } from "./actions";

/** Gera o link de redefinição de senha de uma conta, para mandar à pessoa pelo WhatsApp. */
export function ResetLink() {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ ok: true; url: string } | { ok: false; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="px-5 pb-5 sm:px-6">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setCopied(false); start(async () => setResult(await adminResetLinkAction(email))); }}>
        <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="e-mail da conta" className="w-72" aria-label="E-mail da conta" />
        <Button type="submit" size="sm" variant="secondary" disabled={pending || !email}>Gerar link</Button>
      </form>
      {result && !result.ok && <p className="mt-2 text-sm text-danger">{result.message}</p>}
      {result?.ok && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="link-redefinicao">
          <code className="min-w-0 flex-1 truncate rounded bg-sunken px-2 py-1 text-xs">{result.url}</code>
          <Button size="sm" onClick={async () => { if (await copyText(result.url)) setCopied(true); else window.prompt("Copie o link:", result.url); }}>{copied ? "Copiado" : "Copiar"}</Button>
          <p className="w-full text-xs text-muted">Vale por 1 hora e funciona uma vez. Confirme que está falando com a dona da conta antes de mandar.</p>
        </div>
      )}
    </div>
  );
}
