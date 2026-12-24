import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Simulador } from "./simulador";
import "./embaixadoras.css";

export const metadata: Metadata = {
  title: "Programa de embaixadoras",
  description: "Indique a Gê para quem trabalha com beleza e receba parte de cada mensalidade das suas indicadas.",
};

const CADASTRO = "/cadastro?c=embaixadora";

// Ritmo de exemplo: 5 indicadas novas por mês no Pro (R$ 129), cada uma gera comissão por 6 meses,
// com o 1º mês dela a R$ 103,20 (20% menor), como no material do programa. Total do ano: R$ 10.539,30.
const MESES = [129, 348.3, 541.8, 735.3, 928.8, 1122.3, 1122.3, 1122.3, 1122.3, 1122.3, 1122.3, 1122.3];
const TOPO = 1122.3;

const FAIXAS = [
  { quantas: "1 a 4 indicadas", taxa: "20%", porIndicada: "R$ 25,80", extra: null },
  { quantas: "5 a 9 indicadas", taxa: "25%", porIndicada: "R$ 32,25", extra: "e o seu plano sai de graça" },
  { quantas: "10 ou mais", taxa: "30%", porIndicada: "R$ 38,70", extra: null },
];

const PERTO = [
  "A colega que ainda marca horário no caderno",
  "Quem divide o espaço ou a cadeira com você",
  "As meninas do seu último curso",
  "A cliente que também atende em casa",
];

export default function EmbaixadorasPage() {
  return (
    <div className="emb">
      <header className="emb-nav container">
        <Link href="/" className="emb-marca" aria-label="Gê, página inicial">Gê</Link>
        <p className="emb-nav-programa">Programa de embaixadoras</p>
        <Link href={CADASTRO} className="emb-botao emb-botao-nav">Começar meus 7 dias</Link>
      </header>

      <main>
        <section className="emb-hero container">
          <div className="emb-hero-texto">
            <h1 className="emb-h1">Quanto mais você indica, mais todas rendem.</h1>
            <p className="emb-lead">Eu divido com você parte de cada mensalidade que suas indicadas pagam.</p>
            <div className="emb-acoes">
              <Link href={CADASTRO} className="emb-botao">Começar meus 7 dias</Link>
              <a href="#faixas" className="emb-link">Ver as faixas</a>
            </div>
          </div>
          <Simulador />
        </section>

        <section id="faixas" className="emb-secao container" aria-labelledby="faixas-t">
          <h2 id="faixas-t" className="emb-h2">A sua faixa vale para todas as indicadas, de uma vez.</h2>
          <ol className="emb-faixas">
            {FAIXAS.map((f) => (
              <li key={f.taxa} className="emb-faixa">
                <span className="emb-faixa-quantas">{f.quantas}</span>
                <span className="emb-faixa-taxa num">{f.taxa}</span>
                <span className="emb-faixa-valor">
                  {f.porIndicada} por indicada no mês{f.extra ? <><br />{f.extra}</> : null}
                </span>
              </li>
            ))}
          </ol>
          <p className="emb-texto">Quando você chega à décima indicada, eu passo a pagar 30% de todas, não só da décima. Por isso a próxima indicada sempre importa.</p>
          <p className="emb-nota emb-faixas-nota">Plano Pro a R$ 129. Valores a confirmar até o lançamento.</p>
        </section>

        <section className="emb-secao emb-ritmo container" aria-labelledby="ritmo-t">
          <div className="emb-ritmo-texto">
            <h2 id="ritmo-t" className="emb-h2">Uma indicada por semana muda o seu ano.</h2>
            <p className="emb-figura num"><span className="emb-moeda">R$</span>1.122,30</p>
            <p className="emb-texto">por mês a partir do sexto mês, com 5 indicadas novas por mês no Pro.</p>
            <p className="emb-figura num"><span className="emb-moeda">R$</span>10.539,30</p>
            <p className="emb-texto">em comissões no primeiro ano, se todas continuarem pagando.</p>
          </div>
          <figure className="emb-grafico">
            <ol className="emb-barras" aria-label="Comissão por mês, do 1º ao 12º mês">
              {MESES.map((v, i) => (
                <li key={i} className="emb-barra-col">
                  <span className="emb-barra" style={{ height: `${Math.round((v / TOPO) * 100)}%` }} />
                  <span className="emb-barra-mes num">{i + 1}º</span>
                  <span className="visually-hidden">{v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
                </li>
              ))}
            </ol>
            <figcaption className="emb-nota">Conta de exemplo, não promessa de ganho. Cada indicada gera comissão por 6 meses.</figcaption>
          </figure>
        </section>

        <section className="emb-secao emb-produto container" aria-labelledby="produto-t">
          <h2 id="produto-t" className="emb-h2">Você indica o que você mesma usa.</h2>
          <figure className="emb-tela">
            <Image src="/embaixadoras/agenda-inicio.jpg" alt="Tela inicial da Gê com os alertas de quem não confirmou, os atendimentos do dia e o link de agendamento" width={1600} height={1000} sizes="(max-width: 60rem) 100vw, 900px" />
            <figcaption className="emb-nota">A agenda avisa quem não confirmou e quem costuma faltar.</figcaption>
          </figure>
          <figure className="emb-celular">
            <Image src="/embaixadoras/cliente-agenda.jpg" alt="Página de agendamento online da Gê no celular, com os serviços, os preços e o próximo horário livre" width={585} height={1266} sizes="300px" />
            <figcaption className="emb-nota">A cliente marca sozinha pelo link da bio.</figcaption>
          </figure>
          <p className="emb-nota emb-produto-fonte">Telas reais da Gê, na conta de demonstração, com dados fictícios.</p>
        </section>

        <section className="emb-secao emb-perto container" aria-labelledby="perto-t">
          <h2 id="perto-t" className="emb-h2">As suas próximas indicadas já estão perto de você.</h2>
          <ul className="emb-perto-lista">
            {PERTO.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <p className="emb-texto">Sempre que alguém perguntar como você se organiza, mande o seu link. Vender, cobrar e dar suporte fica comigo.</p>
        </section>

        <section className="emb-secao emb-comeco container" aria-labelledby="comeco-t">
          <h2 id="comeco-t" className="emb-h2">O primeiro passo é usar a Gê por 7 dias.</h2>
          <ol className="emb-linha">
            <li><strong>Hoje</strong> você cria a sua conta, sem cartão.</li>
            <li><strong>No 7º dia</strong> a gente conversa 15 minutos sobre o que ajudou.</li>
            <li><strong>Depois</strong> você recebe o seu link de embaixadora e o material para divulgar.</li>
          </ol>
          <p className="emb-nota">Comissão por Pix até o dia 10 do mês seguinte, a partir de R$ 30. Você diz que é embaixadora e não promete resultado a ninguém. Termos por escrito antes de começar.</p>
        </section>

        <section className="emb-fecho container" aria-labelledby="fecho-t">
          <h2 id="fecho-t" className="emb-h2">Quem vai ser a sua primeira indicada?</h2>
          <Link href={CADASTRO} className="emb-botao">Começar meus 7 dias</Link>
        </section>
      </main>

      <footer className="emb-rodape container">
        <span className="emb-marca">Gê</span>
        <p className="emb-nota">Pedro Chaves, fundador da Gê</p>
        <nav className="emb-rodape-links" aria-label="Documentos">
          <Link href="/privacidade">Privacidade</Link>
          <Link href="/termos">Termos de uso</Link>
        </nav>
      </footer>
    </div>
  );
}
