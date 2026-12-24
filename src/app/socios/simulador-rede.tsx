"use client";

import { useId, useState } from "react";

// Programa de sócios comerciais (condições a confirmar até o lançamento):
// o sócio fica com 50% do lucro líquido das assinaturas da rede dele. A calculadora mostra só a
// receita da rede (salões × Pro a R$ 129), porque o lucro depende dos custos definidos no contrato.
const PRECO_PRO = 129;
const MAXIMO = 2000;
const MARCOS = [5_000, 10_000, 25_000, 50_000, 100_000, 250_000];

export function receitaMensal(n: number): number {
  return n * PRECO_PRO;
}

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const milhares = (v: number) => (v >= 1000 ? `R$\u00a0${(v / 1000).toLocaleString("pt-BR")}\u00a0mil` : real(v));

function proximoMarco(n: number): string {
  const atual = receitaMensal(n);
  const marco = MARCOS.find((m) => m > atual);
  if (!marco) return "A sua rede já passa de R$ 250 mil por mês. Cada salão novo continua somando.";
  const falta = Math.ceil((marco - atual) / PRECO_PRO);
  return `Com mais ${falta === 1 ? "1 salão" : `${falta} salões`}, a sua rede passa de ${milhares(marco)} por mês.`;
}

export function SimuladorRede() {
  const [n, setN] = useState(40);
  const id = useId();
  const receita = receitaMensal(n);
  const mudar = (v: number) => setN(Math.min(MAXIMO, Math.max(0, v)));

  return (
    <form className="emb-sim" aria-labelledby={`${id}-t`} onSubmit={(e) => e.preventDefault()}>
      <label id={`${id}-t`} htmlFor={`${id}-n`} className="emb-sim-titulo">Quantos salões assinam a Gê na sua rede?</label>
      <div className="emb-sim-controle">
        <button type="button" className="emb-sim-botao" onClick={() => mudar(n - 10)} disabled={n <= 0} aria-label="Dez salões a menos">−</button>
        <input
          id={`${id}-n`}
          className="emb-sim-numero emb-sim-numero-largo num"
          type="number"
          inputMode="numeric"
          min={0}
          max={MAXIMO}
          value={n}
          onChange={(e) => mudar(Number(e.target.value) || 0)}
        />
        <button type="button" className="emb-sim-botao" onClick={() => mudar(n + 10)} disabled={n >= MAXIMO} aria-label="Dez salões a mais">+</button>
      </div>
      <input
        className="emb-sim-faixa-range"
        type="range"
        min={0}
        max={500}
        step={10}
        value={Math.min(n, 500)}
        onChange={(e) => mudar(Number(e.target.value))}
        aria-label="Arraste para escolher quantos salões"
      />
      <output className="emb-sim-resultado" htmlFor={`${id}-n`} aria-live="polite">
        <span className="emb-sim-valor num"><span className="emb-moeda">R$</span>{receita.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        <span className="emb-sim-por">de receita por mês na sua rede</span>
      </output>
      <p className="emb-sim-empurrao">Metade do lucro líquido dessa receita é sua.</p>
      <p className="emb-sim-proxima">{proximoMarco(n)} Cada salão novo soma <strong className="num">+{real(PRECO_PRO)}</strong> por mês.</p>
    </form>
  );
}
