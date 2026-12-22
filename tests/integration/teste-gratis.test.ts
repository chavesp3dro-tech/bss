import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Sql } from "@/server/db";
import { withSystem } from "@/server/db";
import { createOrg, createUser, freshDatabase, futureDate } from "../support/db";
import { TRIAL_MIN_END, newTrialEnd } from "@/domain/plans";
import { extendTrial, listTrialAccounts } from "@/server/modules/trial";
import { BOOKING_UNAVAILABLE_MESSAGE, bookOnline, firstAvailableSlots, getPublicBusiness, publicSlots } from "@/server/modules/public-booking";
import { DomainError } from "@/server/errors";

const DIA = 86_400_000;
let sql: Sql;
beforeAll(async () => { sql = await freshDatabase(); });
afterAll(() => sql.end());

type Status = "trialing" | "active" | "past_due" | "canceled";
const setSub = (orgId: string, status: Status, trialEndsAt: Date | null, graceUntil: Date | null = null) =>
  sql`update app.subscriptions set status = ${status}, trial_ends_at = ${trialEndsAt}, grace_until = ${graceUntil} where organization_id = ${orgId}`;
const trialOf = async (orgId: string) =>
  (await sql<{ trial_ends_at: Date | null; status: Status }[]>`select trial_ends_at, status from app.subscriptions where organization_id = ${orgId}`)[0]!;
const runMigration = () =>
  sql.begin((tx) => tx.unsafe(readFileSync(path.join(process.cwd(), "db", "migrations", "0012_teste_ate_lancamento.sql"), "utf8")));

describe("migration 0012: teste até o lançamento", () => {
  it("só aumenta o teste de contas em teste, registra na auditoria e é idempotente", async () => {
    const vencida = await createOrg(sql, "Vencida");
    const semData = await createOrg(sql, "Sem Data");
    const depois = await createOrg(sql, "Depois");
    const ativa = await createOrg(sql, "Ativa");
    const pendente = await createOrg(sql, "Pendente");
    const cancelada = await createOrg(sql, "Cancelada");
    const longe = new Date("2027-06-01T12:00:00Z");
    const passado = new Date("2026-11-01T12:00:00Z");
    await setSub(vencida.orgId, "trialing", passado);
    await setSub(semData.orgId, "trialing", null);
    await setSub(depois.orgId, "trialing", longe);
    await setSub(ativa.orgId, "active", null);
    await setSub(pendente.orgId, "past_due", passado, passado);
    await setSub(cancelada.orgId, "canceled", passado);

    await runMigration();
    expect((await trialOf(vencida.orgId)).trial_ends_at).toEqual(TRIAL_MIN_END);
    expect((await trialOf(semData.orgId)).trial_ends_at).toEqual(TRIAL_MIN_END);
    expect((await trialOf(depois.orgId)).trial_ends_at).toEqual(longe); // nunca diminui
    expect(await trialOf(ativa.orgId)).toEqual({ status: "active", trial_ends_at: null });
    expect(await trialOf(pendente.orgId)).toEqual({ status: "past_due", trial_ends_at: passado });
    expect(await trialOf(cancelada.orgId)).toEqual({ status: "canceled", trial_ends_at: passado });
    expect((await sql`select 1 from app.organizations`).length).toBe(6); // nada apagado

    const logs = await sql<{ organization_id: string; data: { antes: string | null; origem: string } }[]>`
      select organization_id, data from app.audit_log where action = 'subscription.trial_extended' order by id`;
    expect(logs.map((l) => l.organization_id).sort()).toEqual([vencida.orgId, semData.orgId].sort());
    expect(new Date(logs.find((l) => l.organization_id === vencida.orgId)!.data.antes!)).toEqual(passado);
    expect(logs.find((l) => l.organization_id === semData.orgId)!.data.antes).toBeNull();

    await runMigration(); // de novo: nada muda
    expect((await sql`select 1 from app.audit_log where action = 'subscription.trial_extended'`).length).toBe(2);
    expect((await trialOf(vencida.orgId)).trial_ends_at).toEqual(TRIAL_MIN_END);
  });

  it("conta nova já nasce com o teste até o lançamento (ou 14 dias, o que for maior)", async () => {
    const antes = Date.now();
    const nova = await createOrg(sql, "Nova");
    const fim = (await trialOf(nova.orgId)).trial_ends_at!.getTime();
    expect(fim).toBeGreaterThanOrEqual(TRIAL_MIN_END.getTime());
    expect(fim).toBeGreaterThanOrEqual(newTrialEnd(new Date(antes)).getTime());
    expect(fim).toBeLessThanOrEqual(newTrialEnd(new Date()).getTime());
  });
});

describe("admin estende o teste de um salão", () => {
  it("+dias e até uma data, só aumentando, com auditoria", async () => {
    const admin = await createUser(sql, "Admin");
    const s = await createOrg(sql, "Estender");
    const now = new Date();
    await setSub(s.orgId, "trialing", new Date(now.getTime() - DIA));

    const r = await withSystem((tx) => extendTrial(tx, admin, s.orgId, { days: 7 }, now), sql);
    expect(r.ok).toBe(true);
    expect((await trialOf(s.orgId)).trial_ends_at!.getTime()).toBe(now.getTime() + 7 * DIA);

    // Data anterior ao fim atual: recusa e não mexe.
    const menor = await withSystem((tx) => extendTrial(tx, admin, s.orgId, { until: new Date(now.getTime() + 2 * DIA) }, now), sql);
    expect(menor.ok).toBe(false);
    expect((await trialOf(s.orgId)).trial_ends_at!.getTime()).toBe(now.getTime() + 7 * DIA);

    const ate = new Date(now.getTime() + 40 * DIA);
    expect((await withSystem((tx) => extendTrial(tx, admin, s.orgId, { until: ate }, now), sql)).ok).toBe(true);
    expect((await trialOf(s.orgId)).trial_ends_at).toEqual(ate);

    const logs = await sql<{ actor_user_id: string; entity_id: string; data: { antes: string; depois: string; dias?: number } }[]>`
      select actor_user_id, entity_id, data from app.audit_log where action = 'admin.trial_extended' and organization_id = ${s.orgId} order by id`;
    expect(logs.length).toBe(2);
    expect(logs[0]).toMatchObject({ actor_user_id: admin, entity_id: s.orgId, data: { dias: 7 } });
    expect(new Date(logs[1]!.data.depois)).toEqual(ate);
  });

  it("não estende conta ativa nem salão inexistente", async () => {
    const admin = await createUser(sql, "Admin 2");
    const s = await createOrg(sql, "Pagando");
    await setSub(s.orgId, "active", null);
    expect((await withSystem((tx) => extendTrial(tx, admin, s.orgId, { days: 7 }), sql)).ok).toBe(false);
    expect(await trialOf(s.orgId)).toEqual({ status: "active", trial_ends_at: null });
    expect((await withSystem((tx) => extendTrial(tx, admin, "00000000-0000-0000-0000-000000000000", { days: 7 }), sql)).ok).toBe(false);
  });

  it("a lista do painel mostra contas em teste (inclusive encerradas) e esconde demonstração", async () => {
    const enc = await createOrg(sql, "Encerrada Lista");
    await setSub(enc.orgId, "trialing", new Date(Date.now() - DIA));
    const demo = await createOrg(sql, "Demo Lista");
    await sql`update app.organizations set is_demo = true where id = ${demo.orgId}`;
    const lista = await withSystem((tx) => listTrialAccounts(tx), sql);
    expect(lista.find((t) => t.orgId === enc.orgId)?.summary.kind).toBe("trial_over");
    expect(lista.find((t) => t.orgId === demo.orgId)).toBeUndefined();
    expect(lista[0]!.orgId).toBe(enc.orgId); // as que acabam primeiro no topo
  });
});

describe("link público com a conta só leitura", () => {
  const pedido = (serviceId: string, date: string, time: string) => ({
    serviceId, professionalId: null, date, time, fullName: "Cliente Teste", phone: "(11) 97777-0000", email: "", acceptPolicy: true as const, marketingConsent: false,
  });

  it("teste encerrado: não oferece horário e recusa o pedido no servidor; estendido, volta a aceitar", async () => {
    const admin = await createUser(sql, "Admin 3");
    const s = await createOrg(sql, "Link Travado");
    const date = futureDate(5);
    const livre = (await withSystem(async (tx) => publicSlots(tx, (await getPublicBusiness(tx, s.slug))!, s.serviceId, null, date), sql))[0]!;

    await setSub(s.orgId, "trialing", new Date(Date.now() - DIA));
    const biz = (await withSystem((tx) => getPublicBusiness(tx, s.slug), sql))!;
    expect(biz.acceptsBookings).toBe(false);
    expect(await withSystem((tx) => publicSlots(tx, biz, s.serviceId, null, date), sql)).toEqual([]);
    expect(await withSystem((tx) => firstAvailableSlots(tx, biz), sql)).toEqual({});
    const erro = await withSystem((tx) => bookOnline(tx, biz, pedido(s.serviceId, date, livre.time)), sql).catch((e) => e);
    expect(erro).toBeInstanceOf(DomainError);
    expect(erro.message).toBe(BOOKING_UNAVAILABLE_MESSAGE);
    expect((await sql`select 1 from app.appointments where organization_id = ${s.orgId}`).length).toBe(0);

    expect((await withSystem((tx) => extendTrial(tx, admin, s.orgId, { days: 14 }), sql)).ok).toBe(true);
    const liberado = (await withSystem((tx) => getPublicBusiness(tx, s.slug), sql))!;
    expect(liberado.acceptsBookings).toBe(true);
    const r = await withSystem((tx) => bookOnline(tx, liberado, pedido(s.serviceId, date, livre.time)), sql);
    expect(r.status).toBe("pending");
  });

  it("conta cancelada também trava; conta de demonstração nunca trava; conta ativa aceita", async () => {
    const c = await createOrg(sql, "Link Cancelada");
    await setSub(c.orgId, "canceled", null);
    expect((await withSystem((tx) => getPublicBusiness(tx, c.slug), sql))!.acceptsBookings).toBe(false);

    const d = await createOrg(sql, "Link Demo");
    await setSub(d.orgId, "trialing", new Date(Date.now() - DIA));
    await sql`update app.organizations set is_demo = true where id = ${d.orgId}`;
    expect((await withSystem((tx) => getPublicBusiness(tx, d.slug), sql))!.acceptsBookings).toBe(true);

    const a = await createOrg(sql, "Link Ativa");
    await setSub(a.orgId, "active", null);
    expect((await withSystem((tx) => getPublicBusiness(tx, a.slug), sql))!.acceptsBookings).toBe(true);
  });
});
