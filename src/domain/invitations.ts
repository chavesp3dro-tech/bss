import { ROLE_LABEL, can, type Role } from "@/domain/permissions";

/** Validade do link de convite. */
export const INVITE_TTL_DAYS = 7;

/** Quem tem "team.manage" convida; só a dona convida (ou promove alguém a) dona. */
export function canAssignRole(actor: Role, target: Role): boolean {
  if (!can(actor, "team.manage")) return false;
  return target !== "owner" || actor === "owner";
}

/** Mexer no acesso de alguém (trocar papel, remover, reenviar/cancelar convite): a gerente nunca mexe em dona. */
export function canManageRole(actor: Role, current: Role): boolean {
  if (!can(actor, "team.manage")) return false;
  return current !== "owner" || actor === "owner";
}

/** Papéis que a pessoa pode escolher no formulário, na ordem em que aparecem. */
export function assignableRoles(actor: Role): Role[] {
  return (["receptionist", "professional", "manager", "owner"] as const).filter((r) => canAssignRole(actor, r));
}

export const ROLE_HINT: Record<Role, string> = {
  owner: "Tudo, inclusive plano e acesso da equipe.",
  manager: "Quase tudo: agenda, clientes, serviços, equipe e relatórios. Não mexe no plano nem em proprietárias.",
  receptionist: "Agenda de todas, clientes e pagamentos. Não vê relatórios nem configurações.",
  professional: "Só a própria agenda e as clientes.",
};

export type InviteState = "pending" | "expired" | "accepted" | "revoked";
export function inviteState(inv: { expires_at: Date; accepted_at: Date | null; revoked_at: Date | null }, now = new Date()): InviteState {
  if (inv.accepted_at) return "accepted";
  if (inv.revoked_at) return "revoked";
  return inv.expires_at.getTime() <= now.getTime() ? "expired" : "pending";
}

/** Texto pronto para mandar o convite pelo WhatsApp da própria dona (wa.me, sem número: ela escolhe o contato). */
export function inviteWhatsAppText(p: { name: string; businessName: string; role: Role; url: string }): string {
  const first = p.name.trim().split(/\s+/)[0] || p.name;
  return `Oi, ${first}! Você foi convidada para acessar o ${p.businessName} na Gê como ${ROLE_LABEL[p.role]}. ` +
    `Para entrar, abra este link (vale por ${INVITE_TTL_DAYS} dias e só funciona uma vez): ${p.url}`;
}

export function inviteWhatsAppUrl(p: Parameters<typeof inviteWhatsAppText>[0]): string {
  return `https://wa.me/?text=${encodeURIComponent(inviteWhatsAppText(p))}`;
}
