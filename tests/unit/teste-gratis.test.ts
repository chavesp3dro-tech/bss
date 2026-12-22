import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TRIAL_DAYS, TRIAL_MIN_END, extendedTrialEnd, newTrialEnd, subscriptionSummary } from "@/domain/plans";

const DIA = 86_400_000;

describe("teste grátis até o lançamento", () => {
  it("a data mínima é 01/02/2027 23:59:59 em Brasília", () => {
    expect(TRIAL_MIN_END.toISOString()).toBe("2027-02-02T02:59:59.000Z");
  });

  it("a migration 0012 usa exatamente a mesma data de TRIAL_MIN_END", () => {
    const body = readFileSync(path.join(process.cwd(), "db", "migrations", "0012_teste_ate_lancamento.sql"), "utf8");
    const datas = [...body.matchAll(/timestamptz '([^']+)'/g)].map((m) => m[1]!);
    expect(datas.length).toBeGreaterThan(0);
    for (const d of datas) expect(new Date(d.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00")).getTime()).toBe(TRIAL_MIN_END.getTime());
  });

  it("conta nova: max(agora + 14 dias, data do lançamento)", () => {
    expect(newTrialEnd(new Date("2026-12-21T12:00:00Z")).getTime()).toBe(TRIAL_MIN_END.getTime());
    const tarde = new Date("2027-01-25T12:00:00Z");
    expect(newTrialEnd(tarde).getTime()).toBe(tarde.getTime() + TRIAL_DAYS * DIA);
  });
});

describe("estender o teste (admin)", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  it("teste vencido: conta os dias a partir de hoje", () => {
    expect(extendedTrialEnd(new Date("2026-12-01T00:00:00Z"), { days: 7 }, now)!.getTime()).toBe(now.getTime() + 7 * DIA);
    expect(extendedTrialEnd(null, { days: 14 }, now)!.getTime()).toBe(now.getTime() + 14 * DIA);
  });
  it("teste vigente: soma os dias ao fim atual", () => {
    expect(extendedTrialEnd(TRIAL_MIN_END, { days: 30 }, now)!.getTime()).toBe(TRIAL_MIN_END.getTime() + 30 * DIA);
  });
  it("até uma data: só se aumentar o fim atual", () => {
    const ate = new Date("2027-03-01T02:59:59Z");
    expect(extendedTrialEnd(TRIAL_MIN_END, { until: ate }, now)).toEqual(ate);
    expect(extendedTrialEnd(TRIAL_MIN_END, { until: new Date("2027-01-15T00:00:00Z") }, now)).toBeNull(); // diminuiria
    expect(extendedTrialEnd(null, { until: new Date("2026-12-20T00:00:00Z") }, now)).toBeNull(); // passado
  });
  it("recusa dias inválidos e mais de um ano", () => {
    expect(extendedTrialEnd(null, { days: 0 }, now)).toBeNull();
    expect(extendedTrialEnd(null, { days: 2.5 }, now)).toBeNull();
    expect(extendedTrialEnd(null, { until: new Date(now.getTime() + 400 * DIA) }, now)).toBeNull();
  });
});

describe("situação da assinatura (aba Plano)", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const base = { plan: "solo" as const, graceUntil: null };
  it("em teste até X", () => {
    expect(subscriptionSummary({ ...base, status: "trialing", trialEndsAt: TRIAL_MIN_END }, now)).toEqual({ kind: "trial", label: "Em teste", endsAt: TRIAL_MIN_END });
  });
  it("teste vencido não aparece como 'Em teste'", () => {
    const fim = new Date("2026-12-20T12:00:00Z");
    expect(subscriptionSummary({ ...base, status: "trialing", trialEndsAt: fim }, now)).toEqual({ kind: "trial_over", label: "Teste encerrado", endedAt: fim });
  });
  it("ativa, pendente e cancelada", () => {
    expect(subscriptionSummary({ ...base, status: "active", trialEndsAt: null }, now).kind).toBe("active");
    expect(subscriptionSummary({ ...base, status: "past_due", trialEndsAt: null, graceUntil: new Date("2026-12-25") }, now).kind).toBe("grace");
    expect(subscriptionSummary({ ...base, status: "past_due", trialEndsAt: null, graceUntil: new Date("2026-12-01") }, now).kind).toBe("paused");
    expect(subscriptionSummary({ ...base, status: "canceled", trialEndsAt: null }, now)).toEqual({ kind: "paused", label: "Cancelada" });
  });
});
