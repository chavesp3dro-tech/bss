"use client";
import { useActionState, useState, useTransition } from "react";
import { Check, Copy, Link2, MessageCircle, UserPlus } from "lucide-react";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { ActionForm, Field, FormMessage, Input, Select, SubmitButton } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { ROLE_LABEL, type Role } from "@/domain/permissions";
import { INVITE_TTL_DAYS, ROLE_HINT, assignableRoles, canManageRole } from "@/domain/invitations";
import {
  changeMemberRoleAction, inviteMemberAction, removeMemberAction, resendInviteAction, revokeInviteAction, type InviteLink,
} from "./acesso-actions";

export type MemberRow = { userId: string; name: string; email: string; role: Role; professionalId: string | null; professionalName: string | null };
export type InviteRow = { id: string; fullName: string; email: string; role: Role; expired: boolean; expiresLabel: string; professionalName: string | null };
export type ProfessionalOption = { id: string; name: string; linkedUserId: string | null };

function ProfessionalSelect({ id, professionals, value, onChange, exceptUserId, error }: {
  id: string; professionals: ProfessionalOption[]; value: string; onChange?: (v: string) => void; exceptUserId?: string; error?: string | string[];
}) {
  const free = professionals.filter((p) => !p.linkedUserId || p.linkedUserId === exceptUserId);
  return (
    <Field label="Qual profissional da equipe é ela?" htmlFor={id} error={error}
      hint={free.length ? "É a agenda que ela vai ver e atender." : "Cadastre a profissional em Equipe primeiro (ou todas já têm acesso)."}>
      <Select id={id} name="professionalId" value={value} onChange={(e) => onChange?.(e.target.value)} aria-invalid={!!error}>
        <option value="">Escolha…</option>
        {free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
    </Field>
  );
}

/** O link do convite, para copiar ou mandar pelo WhatsApp. Só aparece logo depois de criar (no banco fica só o hash). */
function LinkPanel({ link, onClose }: { link: InviteLink; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-accent-muted bg-accent-subtle/60 p-4 text-sm">
      <p className="text-ink">
        Convite para <b className="font-semibold">{link.fullName}</b> pronto. Mande o link para ela{link.emailed ? <> (também mandamos para <b className="font-semibold">{link.email}</b>)</> : null}.
      </p>
      <Input readOnly value={link.url} aria-label="Link do convite" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={async () => {
          if (await copyText(link.url)) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
          else window.prompt("Copie o link do convite:", link.url);
        }}>
          {copied ? <><Check className="h-3.5 w-3.5" />Copiado</> : <><Copy className="h-3.5 w-3.5" />Copiar link</>}
        </Button>
        <a href={link.whatsappUrl} target="_blank" rel="noreferrer"
          className="press inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3 text-[13px] font-medium text-ink hover:border-accent-muted sm:h-8">
          <MessageCircle className="h-3.5 w-3.5" />Mandar pelo WhatsApp
        </a>
        <Button size="sm" variant="ghost" onClick={onClose}>Fechar</Button>
      </div>
      <p className="text-xs text-muted">Vale por {INVITE_TTL_DAYS} dias e funciona uma vez só, com o e-mail {link.email}. Guardamos só uma versão embaralhada do link: para copiar de novo depois, gere um link novo.</p>
    </div>
  );
}

function InviteForm({ roles, professionals, onLink }: { roles: Role[]; professionals: ProfessionalOption[]; onLink: (l: InviteLink) => void }) {
  const [role, setRole] = useState<Role>(roles[0] ?? "receptionist");
  const [pro, setPro] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [state, action, pending] = useActionState(async (prev: Awaited<ReturnType<typeof inviteMemberAction>>, data: FormData) => {
    const r = await inviteMemberAction(prev, data);
    if (r?.ok && r.data) { onLink(r.data); setFormKey((k) => k + 1); setPro(""); }
    return r;
  }, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <ActionForm key={formKey} action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" htmlFor="inv-name" error={fe?.fullName}>
          <Input id="inv-name" name="fullName" autoComplete="off" required aria-invalid={!!fe?.fullName} />
        </Field>
        <Field label="E-mail" htmlFor="inv-email" error={fe?.email}>
          <Input id="inv-email" name="email" type="email" inputMode="email" autoComplete="off" required aria-invalid={!!fe?.email} />
        </Field>
      </div>
      <Field label="Papel" htmlFor="inv-role" error={fe?.role} hint={ROLE_HINT[role]}>
        <Select id="inv-role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </Field>
      {role === "professional" && <ProfessionalSelect id="inv-pro" professionals={professionals} value={pro} onChange={setPro} error={fe?.professionalId} />}
      <div><SubmitButton pending={pending} pendingLabel="Criando…"><UserPlus className="h-4 w-4" />Criar convite</SubmitButton></div>
    </ActionForm>
  );
}

function EditMember({ member, roles, professionals, onClose }: { member: MemberRow; roles: Role[]; professionals: ProfessionalOption[]; onClose: () => void }) {
  const [role, setRole] = useState<Role>(member.role);
  const [pro, setPro] = useState(member.professionalId ?? "");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  return (
    <Dialog open onClose={onClose} title={`Papel de ${member.name}`} description={member.email}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Voltar</Button>
        <Button disabled={pending} onClick={() => start(async () => {
          const r = await changeMemberRoleAction(member.userId, role, role === "professional" ? pro || null : null);
          if (r?.ok) { toast(r.message!); onClose(); } else setError(r?.message ?? "Não deu certo.");
        })}>{pending ? "Salvando…" : "Salvar"}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        {error && <FormMessage state={{ ok: false, message: error }} />}
        <Field label="Papel" htmlFor="edit-role" hint={ROLE_HINT[role]}>
          <Select id="edit-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        </Field>
        {role === "professional" && <ProfessionalSelect id="edit-pro" professionals={professionals} value={pro} onChange={setPro} exceptUserId={member.userId} />}
      </div>
    </Dialog>
  );
}

export function AcessoManager({ actorRole, actorUserId, members, invites, professionals, readOnly }: {
  actorRole: Role; actorUserId: string; members: MemberRow[]; invites: InviteRow[]; professionals: ProfessionalOption[]; readOnly: boolean;
}) {
  const roles = assignableRoles(actorRole);
  const canInvite = roles.length > 0 && !readOnly;
  const [link, setLink] = useState<InviteLink | null>(null);
  const [editing, setEditing] = useState<MemberRow | null>(null);
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const [revoking, setRevoking] = useState<InviteRow | null>(null);
  const [, start] = useTransition();
  const toast = useToast();
  const run = (fn: () => Promise<{ ok: boolean; message?: string } | null>) => start(async () => {
    const r = await fn();
    if (r?.message) toast(r.message, r.ok ? "success" : "error");
  });

  return (
    <div className="flex flex-col gap-6">
      {canInvite && (
        <Card>
          <CardHeader art="heart" title="Convidar para a equipe" description="Ela recebe um link para criar a senha (ou entrar) e já cai no seu salão." />
          <div className="flex flex-col gap-4 px-5 pt-3 pb-5 sm:px-6 sm:pb-6">
            {link && <LinkPanel link={link} onClose={() => setLink(null)} />}
            <InviteForm roles={roles} professionals={professionals} onLink={setLink} />
          </div>
        </Card>
      )}

      <Card>
        <CardHeader art="shield" title="Equipe com acesso" description={`${members.length} ${members.length === 1 ? "pessoa" : "pessoas"}`} />
        <ul className="divide-y divide-line/70 px-5 pt-2 pb-4 text-sm sm:px-6">
          {members.map((m) => {
            const manageable = !readOnly && m.userId !== actorUserId && canManageRole(actorRole, m.role);
            return (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{m.name}{m.userId === actorUserId && <span className="text-muted"> (você)</span>}</span>
                  <span className="block truncate text-xs text-muted">{m.email}{m.professionalName ? ` · agenda de ${m.professionalName}` : ""}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge variant={m.role === "owner" ? "plum" : "neutral"}>{ROLE_LABEL[m.role]}</Badge>
                  {manageable && <>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(m)}>Trocar papel</Button>
                    <Button size="sm" variant="danger" onClick={() => setRemoving(m)}>Remover</Button>
                  </>}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      {invites.length > 0 && (
        <Card>
          <CardHeader art="notebook" title="Convites em aberto" description="Ainda não foram aceitos" />
          <ul className="divide-y divide-line/70 px-5 pt-2 pb-4 text-sm sm:px-6">
            {invites.map((i) => {
              const manageable = !readOnly && canManageRole(actorRole, i.role);
              return (
                <li key={i.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0">
                    <span className="block truncate">{i.fullName} <Badge className="ml-1" variant={i.expired ? "danger" : "warning"}>{i.expired ? "Vencido" : `Vence ${i.expiresLabel}`}</Badge></span>
                    <span className="block truncate text-xs text-muted">{i.email} · {ROLE_LABEL[i.role]}{i.professionalName ? ` (${i.professionalName})` : ""}</span>
                  </span>
                  {manageable && (
                    <span className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => run(async () => {
                        const r = await resendInviteAction(i.id);
                        if (r?.ok && r.data) { setLink(r.data); window.scrollTo({ top: 0, behavior: "smooth" }); }
                        return r;
                      })}><Link2 className="h-3.5 w-3.5" />Gerar link novo</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRevoking(i)}>Cancelar convite</Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {editing && <EditMember member={editing} roles={roles} professionals={professionals} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} danger title={`Remover o acesso de ${removing?.name ?? ""}?`} confirmLabel="Remover acesso"
        description="Ela deixa de entrar no seu salão na hora. Agenda, clientes e histórico continuam guardados. Para voltar, é só convidar de novo."
        onConfirm={() => { const m = removing!; setRemoving(null); run(() => removeMemberAction(m.userId)); }} />
      <ConfirmDialog open={!!revoking} onClose={() => setRevoking(null)} danger title="Cancelar o convite?" confirmLabel="Cancelar convite"
        description={revoking ? `O link enviado para ${revoking.email} para de funcionar.` : undefined}
        onConfirm={() => { const i = revoking!; setRevoking(null); run(() => revokeInviteAction(i.id)); }} />
    </div>
  );
}
