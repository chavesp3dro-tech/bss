"use client";

import { useId, useState } from "react";

// Condições do material do Programa de Embaixadoras (a confirmar até o lançamento):
// plano Pro a R$ 129; 20% com 1 a 4 indicadas ativas, 25% com 5 a 9, 30% com 10 ou mais;
// a faixa do mês vale para todas; com 5 ativas, o plano da embaixadora sai de graça.
const PRECO_PRO = 129;
const MAXIMO = 60; // teto inicial de indicadas ativas por embaixadora

export function faixa(n: number): number {
  if (n >= 10) return 0.3;
  if (n >= 5) return 0.25;
  if (n >= 1) return 0.2;
  return 0;
}

export function comissaoMensal(n: number): number {
  return Math.round(n * PRECO_PRO * faixa(n) * 100) / 100;
}

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (f: number) => `${Math.round(f * 100)}%`;

function proximoDegrau(n: number): string {
  if (n < 1) return "Com a primeira indicada pagando, a sua comissão começa em 20%.";
  if (n < 5) {
    const falta = 5 - n;
    return `Com mais ${falta === 1 ? "1 indicada" : `${falta} indicadas`}, todas sobem para 25% e o seu plano sai de graça.`;
  }
  if (n < 10) {
    const falta = 10 - n;
    return `Com mais ${falta === 1 ? "1 indicada" : `${falta} indicadas`}, todas sobem para 30%.`;
  }
  return "Você está na faixa mais alta: cada nova indicada soma 30% da mensalidade dela.";
}

export function Simulador() {
  const [n, setN] = useState(3);
  const id = useId();
  const atual = comissaoMensal(n);
  const proxima = n < MAXIMO ? comissaoMensal(n + 1) - atual : 0;
  const mudar = (v: number) => setN(Math.min(MAXIMO, Math.max(0, v)));

  return (
    <form className="emb-sim" aria-labelledby={`${id}-t`} onSubmit={(e) => e.preventDefault()}>
      <label id={`${id}-t`} htmlFor={`${id}-n`} className="emb-sim-titulo">Quantas indicadas pagando você tem?</label>
      <div className="emb-sim-controle">
        <button type="button" className="emb-sim-botao" onClick={() => mudar(n - 1)} disabled={n <= 0} aria-label="Uma indicada a menos">−</button>
        <input
          id={`${id}-n`}
          className="emb-sim-numero num"
          type="number"
          inputMode="numeric"
          min={0}
          max={MAXIMO}
          value={n}
          onChange={(e) => mudar(Number(e.target.value) || 0)}
        />
        <button type="button" className="emb-sim-botao" onClick={() => mudar(n + 1)} disabled={n >= MAXIMO} aria-label="Uma indicada a mais">+</button>
      </div>
      <input
        className="emb-sim-faixa-range"
        type="range"
        min={0}
        max={30}
        value={Math.min(n, 30)}
        onChange={(e) => mudar(Number(e.target.value))}
        aria-label="Arraste para escolher quantas indicadas"
      />
      <output className="emb-sim-resultado" htmlFor={`${id}-n`} aria-live="polite">
        <span className="emb-sim-valor num"><span className="emb-moeda">R$</span>{atual.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        <span className="emb-sim-por">por mês, na faixa de {n > 0 ? pct(faixa(n)) : "20%"}</span>
      </output>
      <p className="emb-sim-empurrao">{proximoDegrau(n)}</p>
      {proxima > 0 && (
        <p className="emb-sim-proxima">
          A sua próxima indicada soma <strong className="num">+{real(proxima)}</strong> por mês.
        </p>
      )}
    </form>
  );
}
