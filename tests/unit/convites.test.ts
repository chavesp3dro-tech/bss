import { describe, expect, it } from "vitest";
import { assignableRoles, canAssignRole, canManageRole, inviteState, inviteWhatsAppText, inviteWhatsAppUrl, INVITE_TTL_DAYS } from "@/domain/invitations";
import { teamInviteEmail } from "@/server/email-templates";
import { getEmailProvider } from "@/server/email";
import { inviteSchema } from "@/server/modules/invitations";

describe("quem convida quem", () => {
  it("a dona dá qualquer papel; a gerente nunca dá nem mexe em proprietária", () => {
    expect(assignableRoles("owner")).toEqual(["receptionist", "professional", "manager", "owner"]);
    expect(assignableRoles("manager")).toEqual(["receptionist", "professional", "manager"]);
    expect(canAssignRole("manager", "owner")).toBe(false);
    expect(canManageRole("manager", "owner")).toBe(false);
    expect(canManageRole("manager", "receptionist")).toBe(true);
    expect(canManageRole("owner", "owner")).toBe(true);
  });

  it("recepção e profissional não convidam ninguém", () => {
    expect(assignableRoles("receptionist")).toEqual([]);
    expect(assignableRoles("professional")).toEqual([]);
    expect(canManageRole("receptionist", "professional")).toBe(false);
  });
});

describe("estado do convite", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  const base = { expires_at: new Date("2027-01-11T12:00:00Z"), accepted_at: null, revoked_at: null };
  it("em aberto, vencido, aceito e cancelado", () => {
    expect(inviteState(base, now)).toBe("pending");
    expect(inviteState({ ...base, expires_at: now }, now)).toBe("expired");
    expect(inviteState({ ...base, accepted_at: now }, now)).toBe("accepted");
    expect(inviteState({ ...base, revoked_at: now }, now)).toBe("revoked");
    // Aceito vale mais que vencido (o histórico mostra o que aconteceu).
    expect(inviteState({ ...base, expires_at: new Date(0), accepted_at: now }, now)).toBe("accepted");
  });
});

describe("mensagens do convite", () => {
  const url = "https://ge.test/convite?token=abc_123-XYZ";
  it("WhatsApp: texto em português com o primeiro nome, o papel, a validade e o link", () => {
    const t = inviteWhatsAppText({ name: "Carla Souza", businessName: "Studio Bela", role: "receptionist", url });
    expect(t).toContain("Oi, Carla!");
    expect(t).toContain("Studio Bela");
    expect(t).toContain("Recepção");
    expect(t).toContain(`${INVITE_TTL_DAYS} dias`);
    expect(t).toContain(url);
    const wa = inviteWhatsAppUrl({ name: "Carla", businessName: "Studio & Cia", role: "manager", url });
    expect(wa.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(wa.slice("https://wa.me/?text=".length))).toContain("Studio & Cia");
  });

  it("e-mail: assunto, link no texto e no botão, nome do salão escapado no HTML", () => {
    const m = teamInviteEmail("carla@x.dev", { businessName: "Studio <Bela>", inviterName: "Ana", roleLabel: "Gerente", url, days: 7 });
    expect(m.to).toBe("carla@x.dev");
    expect(m.subject).toContain("Studio <Bela>");
    expect(m.text).toContain(url);
    expect(m.html).toContain("Studio &lt;Bela&gt;");
    expect(m.html).not.toContain("<Bela>");
    expect(m.html).toContain("Aceitar convite");
  });

  it("sem RESEND_API_KEY e EMAIL_FROM, a produção não tem provedor (o convite funciona só com o link)", () => {
    expect(getEmailProvider({ NODE_ENV: "production" })).toBeNull();
    expect(getEmailProvider({ NODE_ENV: "production", RESEND_API_KEY: "k" })).toBeNull();
    expect(getEmailProvider({ NODE_ENV: "production", RESEND_API_KEY: "k", EMAIL_FROM: "Gê <oi@ge.test>" })!.name).toBe("resend");
  });
});

describe("formulário do convite", () => {
  it("normaliza o e-mail, recusa papel inventado e trata profissional vazia como nenhuma", () => {
    const ok = inviteSchema.parse({ fullName: "  Bia ", email: " BIA@X.Dev ", role: "professional", professionalId: "" });
    expect(ok).toEqual({ fullName: "Bia", email: "bia@x.dev", role: "professional", professionalId: null });
    expect(inviteSchema.safeParse({ fullName: "Bia", email: "bia@x.dev", role: "admin" }).success).toBe(false);
    expect(inviteSchema.safeParse({ fullName: "B", email: "bia@x.dev", role: "manager" }).success).toBe(false);
    expect(inviteSchema.safeParse({ fullName: "Bia", email: "não é e-mail", role: "manager" }).success).toBe(false);
  });
});
