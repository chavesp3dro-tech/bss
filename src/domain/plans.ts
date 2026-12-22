/**
 * Planos são hipóteses comerciais (preços não definidos). Limites e recursos ficam
 * em dados, não espalhados em `if`s — permite experimentar sem mexer em autorização.
 */
export type PlanId = "solo" | "pro" | "studio" | "business";
export type Feature = "online_booking" | "automations" | "multi_professional" | "multi_unit" | "reports_advanced";

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  maxProfessionals: number;
  maxUnits: number;
  features: Feature[];
};

export const PLANS: Record<PlanId, Plan> = {
  solo: {
    id: "solo", name: "Solo", tagline: "Para quem atende sozinha",
    maxProfessionals: 1, maxUnits: 1, features: ["online_booking"],
  },
  pro: {
    id: "pro", name: "Pro", tagline: "Mais automações para crescer",
    maxProfessionals: 2, maxUnits: 1, features: ["online_booking", "automations"],
  },
  studio: {
    id: "studio", name: "Studio", tagline: "Para equipes",
    maxProfessionals: 10, maxUnits: 1, features: ["online_booking", "automations", "multi_professional", "reports_advanced"],
  },
  business: {
    id: "business", name: "Business", tagline: "Várias unidades",
    maxProfessionals: 100, maxUnits: 20,
    features: ["online_booking", "automations", "multi_professional", "multi_unit", "reports_advanced"],
  },
};

export const TRIAL_DAYS = 14;
export const PLAN_DURING_TRIAL: PlanId = "studio";

/**
 * O teste grátis nunca termina antes desta data: a cobrança só chega no lançamento.
 * 01/02/2027 23:59:59 no horário de Brasília (UTC−3, sem horário de verão).
 *
 * ÚNICO lugar da data no código. Para mudar: altere aqui e crie uma migration nova que estenda as
 * contas existentes (como db/migrations/0012_teste_ate_lancamento.sql; migrations já aplicadas não rodam de novo).
 * Um teste confere que a 0012 usa este mesmo instante.
 */
export const TRIAL_MIN_END = new Date("2027-02-01T23:59:59-03:00");

/** Fim do teste de uma conta nova: 14 dias, mas nunca antes de TRIAL_MIN_END. */
export function newTrialEnd(now: Date): Date {
  return new Date(Math.max(now.getTime() + TRIAL_DAYS * 86_400_000, TRIAL_MIN_END.getTime()));
}

/** Pedido do admin para estender o teste: mais N dias (a partir do que for maior, hoje ou o fim atual) ou até uma data. */
export type TrialExtension = { days: number } | { until: Date };
export const TRIAL_EXTENSION_MAX_DAYS = 365;

/**
 * Novo fim do teste. Nunca diminui: devolve null quando o pedido não aumenta o fim atual
 * (ou cai no passado), ou quando passa do limite de um ano a partir de hoje.
 */
export function extendedTrialEnd(current: Date | null, ext: TrialExtension, now: Date): Date | null {
  if ("days" in ext && (!Number.isInteger(ext.days) || ext.days < 1)) return null;
  const base = Math.max(now.getTime(), current?.getTime() ?? 0);
  const end = "days" in ext ? base + ext.days * 86_400_000 : ext.until.getTime();
  if (!Number.isFinite(end) || end <= now.getTime() || (current && end <= current.getTime())) return null;
  if (end > now.getTime() + TRIAL_EXTENSION_MAX_DAYS * 86_400_000 + 86_400_000) return null;
  return new Date(end);
}

/** Como a assinatura aparece para a dona (aba Plano) e para o admin. */
export type SubscriptionSummary =
  | { kind: "trial"; label: "Em teste"; endsAt: Date | null }
  | { kind: "trial_over"; label: "Teste encerrado"; endedAt: Date | null }
  | { kind: "active"; label: "Ativa" }
  | { kind: "grace"; label: "Pagamento pendente"; graceUntil: Date | null }
  | { kind: "paused"; label: "Pagamento pendente" | "Cancelada" };

export function subscriptionSummary(s: SubscriptionState, now: Date): SubscriptionSummary {
  const access = effectiveAccess(s, now);
  switch (s.status) {
    case "active":
      return { kind: "active", label: "Ativa" };
    case "trialing":
      return access === "full" ? { kind: "trial", label: "Em teste", endsAt: s.trialEndsAt } : { kind: "trial_over", label: "Teste encerrado", endedAt: s.trialEndsAt };
    case "past_due":
      return access === "grace" ? { kind: "grace", label: "Pagamento pendente", graceUntil: s.graceUntil } : { kind: "paused", label: "Pagamento pendente" };
    case "canceled":
      return { kind: "paused", label: "Cancelada" };
  }
}

export type SubscriptionState = {
  plan: PlanId;
  status: "trialing" | "active" | "past_due" | "canceled";
  trialEndsAt: Date | null;
  graceUntil: Date | null;
};

/**
 * Acesso efetivo. Bloqueio gradual e previsível, nunca apaga dados:
 * - full: tudo do plano;
 * - grace: inadimplente dentro da tolerância — funciona, com aviso;
 * - read_only: pode consultar e exportar, não cria novos agendamentos;
 */
export type Access = "full" | "grace" | "read_only";

export function effectiveAccess(s: SubscriptionState, now: Date): Access {
  switch (s.status) {
    case "active":
      return "full";
    case "trialing":
      return s.trialEndsAt && s.trialEndsAt > now ? "full" : "read_only";
    case "past_due":
      return s.graceUntil && s.graceUntil > now ? "grace" : "read_only";
    case "canceled":
      return "read_only";
  }
}

export function effectivePlan(s: SubscriptionState, now: Date): Plan {
  if (s.status === "trialing" && s.trialEndsAt && s.trialEndsAt > now) return PLANS[PLAN_DURING_TRIAL];
  return PLANS[s.plan];
}

export function canWrite(s: SubscriptionState, now: Date): boolean {
  return effectiveAccess(s, now) !== "read_only";
}
