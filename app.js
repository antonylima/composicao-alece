"use strict";

const normalizar = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

let dados = null;
let aba = "comissoes";
const abertas = new Set();

const rotuloCargo = (cargo) =>
  cargo === "presidente" ? "Presidente"
  : cargo === "vice_presidente" ? "Vice-presidente" : "Membro";

/* Selo direto, só quando há algo fora do normal. */
function selo(p) {
  if (p.situacao_deputado === "licenciado")
    return `<span class="selo licenciado">Licenciado</span>`;
  if (p.assume_provisoriamente)
    return `<span class="selo provisorio">Assume provisoriamente</span>`;
  if (p.provisorio)
    return `<span class="selo provisorio">Suplente em exercício</span>`;
  return "";
}

const nomePartido = (p) =>
  `${esc(p.nome)}${p.partido ? ` <span class="partido">(${esc(p.partido)})</span>` : ""}`;

/* Linha de uma pessoa: papel, nome clicável e selo de situação. */
function pessoaHTML(p, papel) {
  return `<div class="pessoa">
    <span class="papel">${papel}</span>
    <button type="button" class="nome" data-deputado="${esc(p.nome)}"
      title="Ver em quais comissões ${esc(p.nome)} está">${nomePartido(p)}</button>
    ${selo(p)}
  </div>`;
}

/* Presidente/vice no rosto do card, com a situação real. */
function chefiaHTML(m) {
  if (!m) return "";
  let html = pessoaHTML(m.titular, rotuloCargo(m.cargo));
  if (m.titular.situacao_deputado === "licenciado")
    html += pessoaHTML(m.suplente, "No lugar dele");
  return html;
}

function fraseResumo(c) {
  const r = c.resumo;
  const partes = [`${r.cadeiras} cadeiras`];
  if (r.titular_licenciado)
    partes.push(`${r.titular_licenciado} com titular licenciado`);
  if (r.provisorios)
    partes.push(`${r.provisorios} provisório${r.provisorios > 1 ? "s" : ""}`);
  if (!r.titular_licenciado && !r.provisorios)
    partes.push("sem provisórios");
  return partes.join(" · ");
}

function cadeiraHTML(m) {
  const destaque = m.estado_cadeira !== "titular em exercício";
  return `<li class="cadeira${destaque ? " destaque" : ""}">
    ${m.cargo !== "membros" ? `<div class="cadeira-cargo">${rotuloCargo(m.cargo)}</div>` : ""}
    ${pessoaHTML(m.titular, "Titular")}
    ${pessoaHTML(m.suplente, "Suplente")}
    ${m.nota ? `<p class="nota">${esc(m.nota)}</p>` : ""}
  </li>`;
}

function cardComissao(c) {
  const aberta = abertas.has(c.slug);
  const presidente = c.membros.find((m) => m.cargo === "presidente");
  const vice = c.membros.find((m) => m.cargo === "vice_presidente");
  const meta = [
    c.reuniao_ordinaria ? `Reunião ordinária: ${esc(c.reuniao_ordinaria)}` : "",
    c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
    c.telefone ? esc(c.telefone) : "",
  ].filter(Boolean).join(" · ");
  return `<article class="card" data-slug="${esc(c.slug)}">
    <h2>${esc(c.nome)}</h2>
    <div class="chefia">${chefiaHTML(presidente)}${chefiaHTML(vice)}</div>
    <p class="card-resumo">${fraseResumo(c)}</p>
    <button type="button" class="ver-todos" data-comissao="${esc(c.slug)}" aria-expanded="${aberta}">
      ${aberta ? "Fechar composição ▴" : "Ver composição completa ▾"}
    </button>
    <div class="detalhe${aberta ? "" : " oculto"}">
      <ul class="cadeiras">${c.membros.map(cadeiraHTML).join("")}</ul>
      ${meta ? `<p class="meta">${meta}</p>` : ""}
      <p class="meta"><a href="${esc(c.url)}" target="_blank" rel="noopener">Página oficial da comissão</a></p>
    </div>
  </article>`;
}

function seloSituacao(d) {
  if (d.situacao === "licenciado")
    return `<span class="selo licenciado">Licenciado</span>`;
  if (d.situacao.startsWith("suplente"))
    return `<span class="selo provisorio">Suplente em exercício</span>`;
  return `<span class="selo ok">Em exercício</span>`;
}

function fraseDeputado(d) {
  const lista = d.comissoes || [];
  if (!lista.length) return "Não consta em nenhuma comissão permanente.";
  const titulares = lista.filter((c) => c.papel === "titular").length;
  const suplentes = lista.length - titulares;
  const partes = [`${lista.length} comiss${lista.length > 1 ? "ões" : "ão"}`];
  if (titulares) partes.push(`${titulares} como titular`);
  if (suplentes) partes.push(`${suplentes} como suplente`);
  return partes.join(" · ");
}

function cardDeputado(d) {
  return `<article class="card deputado">
    <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}" loading="lazy">
    <div class="deputado-info">
      <button type="button" class="nome deputado-nome" data-deputado="${esc(d.nome)}"
        title="Ver em quais comissões ${esc(d.nome)} está">${nomePartido(d)}</button>
      <p class="card-resumo">${fraseDeputado(d)}</p>
    </div>
    ${seloSituacao(d)}
  </article>`;
}

function mostrarDeputado(nome) {
  const d = dados.deputados.find((x) => x.nome === nome);
  if (!d) return;
  const linhas = (d.comissoes || []).map((c) => `<li>
      <button type="button" class="link-comissao" data-comissao="${esc(c.slug)}">${esc(c.comissao)}</button>
      <span class="meta">${esc(rotuloCargo(c.cargo))} · ${c.papel === "titular" ? "titular" : "suplente"}${c.condicao.includes("licenciado") ? " · licenciado" : c.condicao.includes("provisório") ? " · provisório" : ""}</span>
    </li>`).join("");
  const painel = document.getElementById("painel");
  painel.innerHTML = `<button type="button" class="fechar" data-fechar>✕ fechar</button>
    <div class="painel-deputado">
      <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}">
      <div>
        <h2>${nomePartido(d)}</h2>
        ${seloSituacao(d)}
        <p class="meta">${fraseDeputado(d)} · <a href="${esc(d.url)}" target="_blank" rel="noopener">Página oficial</a></p>
      </div>
    </div>
    ${linhas ? `<ul class="painel-lista">${linhas}</ul>`
             : "<p>Não consta em nenhuma comissão permanente na fonte oficial.</p>"}`;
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

  const comissoes = dados.comissoes.filter((c) => !termo ||
    normalizar(c.nome + " " + c.membros.map((m) =>
      m.titular.nome + " " + m.suplente.nome + " " +
      (m.titular.partido || "") + " " + (m.suplente.partido || "")).join(" ")).includes(termo));
  const deputados = dados.deputados.filter((d) => !termo ||
    normalizar(d.nome + " " + (d.partido || "") + " " + d.situacao).includes(termo));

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
    const r = d.resumo || {};
    document.getElementById("resumo").textContent =
      `${d.comissoes.length} comissões · ${d.deputados.length} deputados · ` +
      `${r.cadeiras_titular_licenciado ?? 0} cadeiras com titular licenciado · ` +
      `${r.pessoas_provisorias_em_comissoes ?? 0} provisórios em comissões`;
    document.getElementById("fonte").textContent =
      `Fonte: ${d.fonte} · conferido em ${new Date(d.conferido_em).toLocaleString("pt-BR")}`;
    document.getElementById("limites").textContent = (d.limites || []).join(" ");
    render();
  })
  .catch(() => {
    document.getElementById("resumo").textContent =
      "Não foi possível carregar os dados agora. Tente recarregar a página.";
  });

document.getElementById("busca").addEventListener("input", render);
document.getElementById("aba-comissoes").addEventListener("click", () => { aba = "comissoes"; render(); });
document.getElementById("aba-deputados").addEventListener("click", () => { aba = "deputados"; render(); });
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
