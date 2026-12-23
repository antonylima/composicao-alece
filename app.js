"use strict";

const normalizar = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

let dados = null;
let aba = "comissoes";
let filtro = "todas";
const abertas = new Set();

const rotuloCargo = (cargo) =>
  cargo === "presidente" ? "Presidente"
  : cargo === "vice_presidente" ? "Vice-presidente" : "Membro";

function selo(pessoa) {
  if (pessoa.situacao_deputado === "licenciado")
    return `<span class="selo licenciado">licenciado</span>`;
  if (pessoa.provisorio)
    return `<span class="selo provisorio">provisório · suplente em exercício</span>`;
  if (pessoa.assume_provisoriamente)
    return `<span class="selo provisorio">assume provisoriamente</span>`;
  return "";
}

function pessoaHTML(p, papel) {
  const classe = p.situacao_deputado === "licenciado" ? " pessoa-licenciada"
    : (p.provisorio || p.assume_provisoriamente) ? " pessoa-provisoria" : "";
  return `<button type="button" class="pessoa${classe}" data-deputado="${esc(p.nome)}"
    title="Ver em quais comissões ${esc(p.nome)} está">
    <span class="papel">${papel}</span>
    <span class="nome">${esc(p.nome)}${p.partido ? ` <span class="partido">(${esc(p.partido)})</span>` : ""}</span>
    ${selo(p)}
  </button>`;
}

function cadeiraHTML(m) {
  const alerta = m.estado_cadeira !== "titular em exercício";
  return `<li class="cadeira${alerta ? " cadeira-alerta" : ""}">
    <div class="cadeira-cargo">${rotuloCargo(m.cargo)}</div>
    ${pessoaHTML(m.titular, "Titular")}
    ${pessoaHTML(m.suplente, "Suplente")}
    ${m.nota ? `<p class="nota">${esc(m.nota)}</p>` : ""}
  </li>`;
}

function comissaoPassa(c) {
  if (filtro === "todas") return true;
  if (filtro === "provisorio")
    return c.alertas.some((a) => a.tipo === "provisorio" || a.tipo === "titular_licenciado");
  if (filtro === "titular_licenciado")
    return c.alertas.some((a) => a.tipo === "titular_licenciado");
  if (filtro === "suplente_exercicio")
    return c.membros.some((m) => m.titular.provisorio || m.suplente.provisorio);
  if (filtro === "licenciado")
    return c.resumo.licenciados > 0;
  return true;
}

function deputadoPassa(d) {
  if (filtro === "todas") return true;
  if (filtro === "provisorio" || filtro === "suplente_exercicio")
    return d.situacao === "suplente em exercício";
  if (filtro === "licenciado" || filtro === "titular_licenciado")
    return d.situacao === "licenciado";
  return true;
}

function cardComissao(c) {
  const r = c.resumo;
  const selos = [
    r.titular_licenciado ? `<span class="selo licenciado">${r.titular_licenciado} titular licenciado</span>` : "",
    r.provisorios ? `<span class="selo provisorio">${r.provisorios} provisório(s)</span>` : "",
    !r.titular_licenciado && !r.provisorios ? `<span class="selo ok">sem provisórios</span>` : "",
  ].join(" ");
  const alertas = c.alertas.map((a) =>
    `<li class="alerta alerta-${esc(a.tipo)}">${esc(a.nota)}</li>`).join("");
  const aberta = abertas.has(c.slug);
  const meta = [
    c.reuniao_ordinaria ? `Reunião ordinária: ${esc(c.reuniao_ordinaria)}` : "",
    c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
    c.telefone ? esc(c.telefone) : "",
    c.secretario ? `Secretário(a): ${esc(c.secretario)}` : "",
  ].filter(Boolean).join(" · ");
  return `<article class="card" data-slug="${esc(c.slug)}">
    <button type="button" class="card-cabeca" data-comissao="${esc(c.slug)}"
      aria-expanded="${aberta}" title="Ver a composição real">
      <span class="card-titulo">${esc(c.nome)}</span>
      <span class="card-selos">${selos}</span>
      <span class="card-resumo">Presidente: ${esc(c.presidente.nome)}${c.presidente.partido ? ` (${esc(c.presidente.partido)})` : ""}
        · ${r.cadeiras} cadeiras · ${aberta ? "fechar ▴" : "composição real ▾"}</span>
    </button>
    ${alertas ? `<ul class="alertas">${alertas}</ul>` : ""}
    <div class="detalhe${aberta ? "" : " oculto"}">
      ${meta ? `<p class="meta">${meta}</p>` : ""}
      <ul class="cadeiras">${c.membros.map(cadeiraHTML).join("")}</ul>
      <p class="meta"><a href="${esc(c.url)}" target="_blank" rel="noopener">Página oficial da comissão</a></p>
    </div>
  </article>`;
}

function cardDeputado(d) {
  const classe = d.situacao === "licenciado" ? "licenciado"
    : d.situacao.startsWith("suplente") ? "provisorio" : "ok";
  const n = (d.comissoes || []).length;
  return `<article class="card deputado">
    <button type="button" class="deputado-botao" data-deputado="${esc(d.nome)}"
      title="Ver em quais comissões ${esc(d.nome)} está">
      <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}" loading="lazy">
      <span>
        <span class="card-titulo">${esc(d.nome)}</span>
        <span class="meta">${esc(d.partido || "")} · ${n} comissão(ões)</span>
        <span class="selo ${classe}">${esc(d.situacao)}</span>
      </span>
    </button>
  </article>`;
}

function mostrarDeputado(nome) {
  const d = dados.deputados.find((x) => x.nome === nome);
  if (!d) return;
  const linhas = (d.comissoes || []).map((c) => `<li>
      <button type="button" class="link-comissao" data-comissao="${esc(c.slug)}">${esc(c.comissao)}</button>
      — ${esc(rotuloCargo(c.cargo).toLowerCase())}, ${esc(c.condicao)}
      <span class="meta">(${esc(c.estado_cadeira)})</span></li>`).join("");
  const painel = document.getElementById("painel");
  painel.innerHTML = `<button type="button" class="fechar" data-fechar>✕ fechar</button>
    <div class="painel-deputado">
      <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}">
      <div><h2>${esc(d.nome)} <span class="partido">(${esc(d.partido || "")})</span></h2>
      <span class="selo ${d.situacao === "licenciado" ? "licenciado" : d.situacao.startsWith("suplente") ? "provisorio" : "ok"}">${esc(d.situacao)}</span>
      <p class="meta"><a href="${esc(d.url)}" target="_blank" rel="noopener">Página oficial do deputado</a></p></div>
    </div>
    <h3>Comissões (${(d.comissoes || []).length})</h3>
    ${linhas ? `<ul class="painel-lista">${linhas}</ul>` : "<p>Não consta em nenhuma comissão permanente na fonte oficial.</p>"}`;
  painel.classList.remove("oculto");
  painel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function abrirComissao(slug) {
  abertas.add(slug);
  aba = "comissoes";
  render();
  const card = document.querySelector(`[data-slug="${CSS.escape(slug)}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function render() {
  if (!dados) return;
  const termo = normalizar(document.getElementById("busca").value.trim());
  document.getElementById("aba-comissoes").classList.toggle("ativa", aba === "comissoes");
  document.getElementById("aba-deputados").classList.toggle("ativa", aba === "deputados");
  document.querySelectorAll("#filtros button").forEach((b) =>
    b.classList.toggle("ativa", b.dataset.filtro === filtro));

  const comissoes = dados.comissoes.filter((c) => comissaoPassa(c) && (!termo ||
    normalizar(c.nome + " " + c.membros.map((m) =>
      m.titular.nome + " " + m.suplente.nome + " " +
      (m.titular.partido || "") + " " + (m.suplente.partido || "")).join(" ")).includes(termo)));
  const deputados = dados.deputados.filter((d) => deputadoPassa(d) && (!termo ||
    normalizar(d.nome + " " + (d.partido || "") + " " + d.situacao).includes(termo)));

  document.getElementById("lista-comissoes").innerHTML = comissoes.map(cardComissao).join("");
  document.getElementById("lista-deputados").innerHTML = deputados.map(cardDeputado).join("");
  document.getElementById("lista-comissoes").classList.toggle("oculto", aba !== "comissoes");
  document.getElementById("lista-deputados").classList.toggle("oculto", aba !== "deputados");
  document.getElementById("vazio").classList.toggle("oculto",
    (aba === "comissoes" ? comissoes : deputados).length > 0);
}

fetch("data/dados.json")
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => {
    dados = d;
    const quando = new Date(d.conferido_em).toLocaleString("pt-BR");
    const r = d.resumo || {};
    document.getElementById("fonte").textContent =
      `Fonte: ${d.fonte} · conferido em ${quando} · ${d.comissoes.length} comissões · ` +
      `${d.deputados.length} deputados · ${r.cadeiras_titular_licenciado ?? 0} cadeiras com titular licenciado · ` +
      `${r.pessoas_provisorias_em_comissoes ?? 0} provisórios em comissões`;
    document.getElementById("limites").textContent = (d.limites || []).join(" ");
    render();
  })
  .catch(() => {
    document.getElementById("fonte").textContent =
      "Não foi possível carregar os dados agora. Tente recarregar a página.";
  });

document.getElementById("busca").addEventListener("input", render);
document.getElementById("aba-comissoes").addEventListener("click", () => { aba = "comissoes"; render(); });
document.getElementById("aba-deputados").addEventListener("click", () => { aba = "deputados"; render(); });
document.getElementById("filtros").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtro]");
  if (b) { filtro = b.dataset.filtro; render(); }
});
document.body.addEventListener("click", (e) => {
  if (e.target.closest("[data-fechar]")) {
    document.getElementById("painel").classList.add("oculto");
    return;
  }
  const dep = e.target.closest("[data-deputado]");
  if (dep) { mostrarDeputado(dep.dataset.deputado); return; }
  const com = e.target.closest("[data-comissao]");
  if (com) {
    const slug = com.dataset.comissao;
    if (com.classList.contains("link-comissao")) { abrirComissao(slug); return; }
    abertas.has(slug) ? abertas.delete(slug) : abertas.add(slug);
    render();
  }
});
