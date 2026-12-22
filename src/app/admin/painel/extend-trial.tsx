"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { extendTrialAction } from "./actions";

/** Botões do admin para estender o teste grátis de um salão: +7, +14, +30 dias ou até uma data. */
export function ExtendTrial({ orgId, nome }: { orgId: string; nome: string }) {
  const [until, setUntil] = useState("");
  const [pending, start] = useTransition();
  const toast = useToast();
  const run = (payload: { orgId: string; days: number } | { orgId: string; until: string }) =>
    start(async () => { const r = await extendTrialAction(payload); toast(r?.message ?? ""); });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" aria-label={`Estender o teste de ${nome}`}>
      {[7, 14, 30].map((d) => (
        <Button key={d} size="sm" variant="secondary" disabled={pending} onClick={() => run({ orgId, days: d })}>+{d} dias</Button>
      ))}
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (until) run({ orgId, until }); }}>
        <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="w-40" aria-label="Estender até a data" />
        <Button type="submit" size="sm" variant="secondary" disabled={pending || !until}>Estender até</Button>
      </form>
    </div>
  );
}
