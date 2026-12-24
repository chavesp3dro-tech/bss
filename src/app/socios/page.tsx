import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SimuladorRede } from "./simulador-rede";
import "../embaixadoras/embaixadoras.css";

export const metadata: Metadata = {
  title: "Programa de sócios comerciais",
  description: "Leve a Gê para a sua cidade ou o seu nicho, monte a sua rede de salões e fique com metade do lucro líquido dela.",
};

const CADASTRO = "/cadastro?c=socio";

// Ritmo de exemplo: 10 salões novos por mês no Pro (R$ 129), sem contar cancelamentos.
// Mostra a receita da rede, não o lucro: o lucro líquido depende dos custos listados no contrato.
const MESES = Array.from({ length: 12 }, (_, i) => (i + 1) * 10 * 129);
const TOPO = 12 * 10 * 129;

const DIVISAO = [
  { quem: "Eu", texto: "cuido do produto, da cobrança, do suporte às clientes e dos servidores." },
  { quem: "Você", texto: "monta a rede: traz salões, recruta e treina as embaixadoras da sua região." },
  { quem: "Nós", texto: "dividimos meio a meio o lucro líquido das assinaturas da sua rede, todo mês." },
];

const CRESCE = [
  "Os salões e estúdios que você mesmo apresenta",
  "As embaixadoras que você recruta, com todas as indicadas delas",
  "As alunas dos cursos e eventos que você frequenta ou dá",
  "Os salões que você já visita: fornecedores, distribuidoras, parceiros",
];

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function SociosPage() {
  return (
    <div className="emb">
      <header className="emb-nav container">
        <Link href="/" className="emb-marca" aria-label="Gê, página inicial">Gê</Link>
        <p className="emb-nav-programa">Programa de sócios comerciais</p>
        <Link href={CADASTRO} className="emb-botao emb-botao-nav">Começar meus 7 dias</Link>
      </header>

      <main>
        <section className="emb-hero container">
          <div className="emb-hero-texto">
            <h1 className="emb-h1">Metade do lucro da rede que você construir é sua.</h1>
            <p className="emb-lead">Eu cuido do produto. Você leva a Gê para a sua cidade, e a gente divide o resultado meio a meio.</p>
            <div className="emb-acoes">
              <Link href={CADASTRO} className="emb-botao">Começar meus 7 dias</Link>
              <a href="#divisao" className="emb-link">Ver como dividimos</a>
            </div>
          </div>
          <SimuladorRede />
        </section>

        <section id="divisao" className="emb-secao container" aria-labelledby="divisao-t">
          <h2 id="divisao-t" className="emb-h2">Cada um faz uma parte, e o lucro é meio a meio.</h2>
          <ol className="emb-linha">
            {DIVISAO.map((d) => (
              <li key={d.quem}><strong>{d.quem}</strong> {d.texto}</li>
            ))}
          </ol>
          <p className="emb-texto">Você não paga para entrar e não carrega estoque. O que você constrói é a rede, e ela continua rendendo enquanto os salões continuam assinando.</p>
          <p className="emb-nota emb-faixas-nota">Plano Pro a R$ 129. 50% do lucro líquido das assinaturas da sua rede, depois dos custos dela, que ficam listados no contrato. Condições a confirmar até o lançamento.</p>
        </section>

        <section className="emb-secao emb-ritmo container" aria-labelledby="ritmo-t">
          <div className="emb-ritmo-texto">
            <h2 id="ritmo-t" className="emb-h2">Dez salões por mês, e a receita não para de subir.</h2>
            <p className="emb-figura num"><span className="emb-moeda">R$</span>15.480</p>
            <p className="emb-texto">de receita por mês na sua rede no 12º mês, com 120 salões no Pro.</p>
            <p className="emb-figura num">120</p>
            <p className="emb-texto">salões assinando, se você trouxer dez por mês e todos continuarem.</p>
          </div>
          <figure className="emb-grafico">
            <ol className="emb-barras" aria-label="Receita da rede por mês, do 1º ao 12º mês">
              {MESES.map((v, i) => (
                <li key={i} className="emb-barra-col">
                  <span className="emb-barra" style={{ height: `${Math.round((v / TOPO) * 100)}%` }} />
                  <span className="emb-barra-mes num">{i + 1}º</span>
                  <span className="visually-hidden">{real(v)}</span>
                </li>
              ))}
            </ol>
            <figcaption className="emb-nota">Conta de exemplo da receita, não do lucro e nem promessa de ganho. Não desconta cancelamentos.</figcaption>
          </figure>
        </section>

        <section className="emb-secao emb-produto container" aria-labelledby="produto-t">
          <h2 id="produto-t" className="emb-h2">Você leva um produto que já funciona.</h2>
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
          <h2 id="perto-t" className="emb-h2">A sua rede cresce por quatro caminhos ao mesmo tempo.</h2>
          <ul className="emb-perto-lista">
            {CRESCE.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <p className="emb-texto">Cada embaixadora que você traz multiplica a sua rede. Quanto mais gente indicando por você, menos a rede depende só de você.</p>
        </section>

        <section className="emb-secao emb-comeco container" aria-labelledby="comeco-t">
          <h2 id="comeco-t" className="emb-h2">O primeiro passo é conhecer a Gê por dentro.</h2>
          <ol className="emb-linha">
            <li><strong>Hoje</strong> você cria a sua conta e usa a Gê por 7 dias, sem cartão.</li>
            <li><strong>Na conversa</strong> a gente combina a sua cidade ou o seu nicho e o contrato.</li>
            <li><strong>Depois</strong> você recebe o seu link de sócio e o material para montar a rede.</li>
          </ol>
          <p className="emb-nota">Tudo por escrito antes de começar. Você diz que é sócio comercial da Gê e não promete resultado a ninguém.</p>
        </section>

        <section className="emb-fecho container" aria-labelledby="fecho-t">
          <h2 id="fecho-t" className="emb-h2">Até onde você quer levar a sua rede?</h2>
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
