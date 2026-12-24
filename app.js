"use strict";

const normalizar = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

let dados = null;
const abertas = new Set();

/* Ambientes separados: cada um mostra só as suas seções e os seus
   botões. Comissões não herda botão de Deputados, Mesa não herda
   de ninguém — e só o ambiente/seção atual fica marcado. */
const AMBIENTES = {
  comissoes: [
    { secao: "lista-comissoes", rotulo: "Comissões técnicas permanentes" },
    { secao: "presidentes", rotulo: "Presidentes" },
    { secao: "secretarios", rotulo: "Secretários" },
  ],
  deputados: [
    { secao: "lista-deputados", rotulo: "Deputados" },
    { secao: "licenciados", rotulo: "Licenciados" },
    { secao: "assumindo", rotulo: "Suplentes assumindo" },
    { secao: "bancadas", rotulo: "Bancadas" },
  ],
  mesa: [{ secao: "mesa", rotulo: "Mesa Diretora" }],
  orgaos: [{ secao: "orgaos", rotulo: "Órgãos da Casa" }],
  estrutura: [{ secao: "estrutura", rotulo: "Estrutura administrativa" }],
};
const AMBIENTE_DA_SECAO = {};
for (const [amb, secoes] of Object.entries(AMBIENTES))
  for (const s of secoes) AMBIENTE_DA_SECAO[s.secao] = amb;

let ambiente = "comissoes";
let secaoAtual = "lista-comissoes";

function marcarNavegacao() {
  document.querySelectorAll(".abas button[data-ambiente]").forEach((b) => {
    const ativa = b.dataset.ambiente === ambiente;
    b.classList.toggle("ativa", ativa);
    b.setAttribute("aria-selected", ativa);
  });
  document.getElementById("atalhos").innerHTML =
    AMBIENTES[ambiente].map((s) =>
      `<button type="button" data-secao="${s.secao}"
         class="${s.secao === secaoAtual ? "ativa" : ""}"
         ${s.secao === secaoAtual ? 'aria-current="true"' : ""}>${s.rotulo}</button>`
    ).join("");
}

function irPara(novoAmbiente, secao, rolar = true) {
  ambiente = novoAmbiente;
  secaoAtual = secao || AMBIENTES[ambiente][0].secao;
  marcarNavegacao();
  render();
  history.replaceState(null, "", `#${secaoAtual}`);
  if (rolar) {
    const alvo = document.getElementById(secaoAtual);
    if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  observarSecoes();
}

/* Rolando dentro do ambiente, a marcação acompanha a seção à vista. */
let observador = null;
let rolagemProgramada = 0;
function observarSecoes() {
  if (observador) observador.disconnect();
  observador = new IntersectionObserver((entradas) => {
    if (Date.now() < rolagemProgramada) return;
    for (const e of entradas) {
      if (e.isIntersecting && AMBIENTE_DA_SECAO[e.target.id] === ambiente
          && e.target.id !== secaoAtual) {
        secaoAtual = e.target.id;
        marcarNavegacao();
        history.replaceState(null, "", `#${secaoAtual}`);
      }
    }
  }, { rootMargin: "-30% 0px -60% 0px" });
  for (const s of AMBIENTES[ambiente]) {
    const el = document.getElementById(s.secao);
    if (el) observador.observe(el);
  }
}

const rotuloCargo = (cargo) =>
  cargo === "presidente" ? "Presidente"
  : cargo === "vice_presidente" ? "Vice-presidente" : "Membro";

/* Selo direto, só quando há algo fora do normal. */
function selo(p) {
  if (p.situacao_deputado === "licenciado")
    return `<span class="selo licenciado">Licenciado</span>`;
  if (p.suplente_assumindo)
    return `<span class="selo assumindo">Suplente assumindo</span>`;
  if (p.suplente_em_exercicio)
    return `<span class="selo assumindo">Suplente em exercício</span>`;
  return "";
}

const nomePartido = (p) =>
  `${esc(p.nome)}${p.partido ? ` <span class="partido">(${esc(p.partido)})</span>` : ""}`;

/* Link oficial discreto: presente, sem competir com a informação. */
const linkOficial = (url, rotulo) => url
  ? `<a class="link-oficial" href="${esc(url)}" target="_blank" rel="noopener"
       title="${esc(rotulo)} no site da ALECE" aria-label="${esc(rotulo)} no site da ALECE">↗</a>`
  : "";

/* Linha de uma pessoa: papel, nome clicável, link oficial discreto e selo. */
function pessoaHTML(p, papel) {
  return `<div class="pessoa">
    <span class="papel">${papel}</span>
    <span class="nome-linha">
      <button type="button" class="nome" data-deputado="${esc(p.nome)}"
        title="Situação e substituições de ${esc(p.nome)}">${nomePartido(p)}</button>${linkOficial(p.url, `Página de ${p.nome}`)}
    </span>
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
  if (r.suplentes_assumindo)
    partes.push(`${r.suplentes_assumindo} suplente${r.suplentes_assumindo>1?"s":""} assumindo`);
  if (!r.titular_licenciado && !r.suplentes_assumindo)
    partes.push("sem suplente assumindo");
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
    c.secretario ? `Secretário(a): ${esc(c.secretario)}` : "",
    c.reuniao_ordinaria ? `Reunião ordinária: ${esc(c.reuniao_ordinaria)}` : "",
    c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
    c.telefone ? esc(c.telefone) : "",
  ].filter(Boolean).join(" · ");
  return `<article class="card" data-slug="${esc(c.slug)}">
    <h2>${esc(c.nome)}${linkOficial(c.url, `Página da comissão técnica permanente ${c.nome}`)}</h2>
    <div class="chefia">${chefiaHTML(presidente)}${chefiaHTML(vice)}</div>
    <p class="card-resumo">${fraseResumo(c)}</p>
    <button type="button" class="ver-todos" data-comissao="${esc(c.slug)}" aria-expanded="${aberta}">
      ${aberta ? "Fechar composição ▴" : "Ver composição completa ▾"}
    </button>
    <div class="detalhe${aberta ? "" : " oculto"}">
      <ul class="cadeiras">${c.membros.map(cadeiraHTML).join("")}</ul>
      ${meta ? `<p class="meta">${meta}</p>` : ""}
    </div>
  </article>`;
}

function seloSituacao(d) {
  if (d.situacao === "licenciado")
    return `<span class="selo licenciado">Licenciado</span>`;
  if (d.situacao.startsWith("suplente"))
    return `<span class="selo assumindo">Suplente em exercício</span>`;
  return `<span class="selo ok">Em exercício</span>`;
}

function fraseDeputado(d) {
  const lista = d.comissoes || [];
  if (!lista.length) return "Não consta em nenhuma comissão técnica permanente.";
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
      <span class="nome-linha">
        <button type="button" class="nome deputado-nome" data-deputado="${esc(d.nome)}"
          title="Situação e substituições de ${esc(d.nome)}">${nomePartido(d)}</button>${linkOficial(d.url, `Página de ${d.nome}`)}
      </span>
      <p class="card-resumo">${fraseDeputado(d)}</p>
    </div>
    ${seloSituacao(d)}
  </article>`;
}

/* Substituições identificáveis pelo pareamento oficial da comissão técnica permanente
   cruzado com a situação na lista de deputados. A fonte não declara
   quem cada suplente em exercício substitui na Assembleia — esse
   vínculo não é afirmado. */
function substituicoes(nome) {
  const assume = [];      // cadeiras de titular licenciado que ele ocupa
  const substituido = []; // cadeiras dele, licenciado, ocupadas pelo suplente
  for (const c of dados.comissoes) {
    for (const m of c.membros) {
      if (m.titular.situacao_deputado !== "licenciado") continue;
      const item = { comissao: c.nome, slug: c.slug, cargo: m.cargo };
      if (m.suplente.nome === nome) assume.push({ ...item, outro: m.titular });
      if (m.titular.nome === nome) substituido.push({ ...item, outro: m.suplente });
    }
  }
  return { assume, substituido };
}

const nomeClicavel = (p) =>
  `<button type="button" class="nome nome-inline" data-deputado="${esc(p.nome)}"
     title="Situação e substituições de ${esc(p.nome)}">${nomePartido(p)}</button>${linkOficial(p.url, `Página de ${p.nome}`)}`;

function substituicoesHTML(d) {
  const { assume, substituido } = substituicoes(d.nome);
  const blocos = [];
  if (substituido.length) {
    blocos.push(`<div class="substituicao licenciado">
      <h3>Licenciado — quem assume as cadeiras</h3>
      <ul>${substituido.map((s) => `<li>Na comissão técnica permanente
        <button type="button" class="link-comissao" data-comissao="${esc(s.slug)}">${esc(s.comissao)}</button>
        (${esc(rotuloCargo(s.cargo).toLowerCase())}), quem assume é ${nomeClicavel(s.outro)}.</li>`).join("")}
      </ul></div>`);
  }
  if (assume.length) {
    blocos.push(`<div class="substituicao assumindo">
      <h3>Suplente assumindo</h3>
      <ul>${assume.map((s) => `<li>Na comissão técnica permanente
        <button type="button" class="link-comissao" data-comissao="${esc(s.slug)}">${esc(s.comissao)}</button>
        (${esc(rotuloCargo(s.cargo).toLowerCase())}), ocupa a cadeira de ${nomeClicavel(s.outro)}, que está licenciado.</li>`).join("")}
      </ul></div>`);
  }
  if (d.situacao.startsWith("suplente")) {
    blocos.push(`<div class="substituicao assumindo">
      <h3>Suplente em exercício na Assembleia</h3>
      <p>Ocupa uma cadeira de deputado enquanto durar a substituição.
      A fonte oficial não diz quem está sendo substituído no mandato — esse vínculo não é afirmado aqui.</p>
    </div>`);
  }
  if (d.situacao === "licenciado" && !substituido.length) {
    blocos.push(`<div class="substituicao licenciado">
      <h3>Licenciado</h3>
      <p>Está afastado do mandato e não consta como titular de nenhuma comissão técnica permanente na fonte oficial.</p>
    </div>`);
  }
  if (!blocos.length) return "";
  return blocos.join("") +
    `<p class="meta nota-fonte">Leitura do pareamento oficial titular/suplente de cada comissão técnica permanente
     cruzado com a situação na lista de deputados; o ato formal de substituição sai no DOALECE.</p>`;
}

function mostrarDeputado(nome) {
  const d = dados.deputados.find((x) => x.nome === nome);
  if (!d) return;
  const linhas = (d.comissoes || []).map((c) => `<li>
      <button type="button" class="link-comissao" data-comissao="${esc(c.slug)}">${esc(c.comissao)}</button>
      <span class="meta">${esc(rotuloCargo(c.cargo))} · ${c.papel === "titular" ? "titular" : "suplente"}${c.condicao.includes("licenciado") ? " · licenciado" : c.condicao.includes("suplente assumindo") ? " · suplente assumindo" : ""}</span>
    </li>`).join("");
  const painel = document.getElementById("painel");
  painel.innerHTML = `<button type="button" class="fechar" data-fechar>✕ fechar</button>
    <div class="painel-deputado">
      <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}">
      <div>
        <h2>${nomePartido(d)}${linkOficial(d.url, `Página de ${d.nome}`)}</h2>
        ${seloSituacao(d)}
        <p class="meta">${fraseDeputado(d)}</p>
      </div>
    </div>
    ${substituicoesHTML(d)}
    ${linhas ? `<h3 class="painel-subtitulo">Comissões técnicas permanentes</h3><ul class="painel-lista">${linhas}</ul>` : ""}`;
  painel.classList.remove("oculto");
  painel.scrollTop = 0;
}

/* Áreas próprias: licenciados e suplentes assumindo.
   Só entra quem atende à condição; vínculo só onde o pareamento
   oficial da comissão + situação sustenta. */
function renderAreas() {
  const licenciados = dados.deputados.filter((d) => d.situacao === "licenciado");
  document.getElementById("lista-licenciados").innerHTML = licenciados.map((d) => {
    const { substituido } = substituicoes(d.nome);
    const corpo = substituido.length
      ? `<ul>${substituido.map((s) => `<li>Na comissão técnica permanente
          <button type="button" class="link-comissao" data-comissao="${esc(s.slug)}">${esc(s.comissao)}</button>
          (${esc(rotuloCargo(s.cargo).toLowerCase())}), assume ${nomeClicavel(s.outro)}.</li>`).join("")}
        </ul>`
      : `<p class="meta">Não consta como titular de nenhuma comissão técnica permanente na fonte oficial.
         A fonte não diz quem ocupa a cadeira do mandato durante a licença.</p>`;
    return `<article class="area-item licenciado">
      <div class="area-nome">${nomeClicavel(d)} ${seloSituacao(d)}</div>${corpo}
    </article>`;
  }).join("") || `<p class="meta">Nenhum deputado licenciado na fonte oficial.</p>`;

  const assumindo = new Map();
  for (const c of dados.comissoes) {
    for (const m of c.membros) {
      if (m.titular.situacao_deputado !== "licenciado") continue;
      if (!assumindo.has(m.suplente.nome)) assumindo.set(m.suplente.nome, { pessoa: m.suplente, cadeiras: [] });
      assumindo.get(m.suplente.nome).cadeiras.push(
        { comissao: c.nome, slug: c.slug, cargo: m.cargo, outro: m.titular });
    }
  }
  const nasComissoes = [...assumindo.values()].map(({ pessoa, cadeiras }) =>
    `<article class="area-item assumindo">
      <div class="area-nome">${nomeClicavel(pessoa)} <span class="selo assumindo">Suplente assumindo</span></div>
      <ul>${cadeiras.map((s) => `<li>Na comissão técnica permanente
        <button type="button" class="link-comissao" data-comissao="${esc(s.slug)}">${esc(s.comissao)}</button>
        (${esc(rotuloCargo(s.cargo).toLowerCase())}), no lugar de ${nomeClicavel(s.outro)}, em licença.</li>`).join("")}
      </ul>
    </article>`).join("");

  const suplentes = dados.deputados.filter((d) => d.situacao.startsWith("suplente"));
  const naAssembleia = suplentes.map((d) =>
    `<article class="area-item assumindo">
      <div class="area-nome">${nomeClicavel(d)} ${seloSituacao(d)}</div>
      <p class="meta">${fraseDeputado(d)} Ocupa uma cadeira de deputado enquanto durar a substituição;
      a fonte oficial não diz quem está sendo substituído no mandato.</p>
    </article>`).join("");

  document.getElementById("lista-assumindo").innerHTML =
    `<h3 class="area-grupo">Nas comissões técnicas permanentes, no lugar do titular licenciado</h3>
     <div class="area-grade">${nasComissoes || `<p class="meta">Nenhum suplente assumindo cadeira de comissão técnica permanente.</p>`}</div>
     <h3 class="area-grupo">Suplentes em exercício na Assembleia</h3>
     <div class="area-grade">${naAssembleia || `<p class="meta">Nenhum suplente em exercício na fonte oficial.</p>`}</div>`;
  document.getElementById("conta-licenciados").textContent = licenciados.length;
  document.getElementById("conta-assumindo").textContent = assumindo.size + suplentes.length;
}


/* ---------- Quem é quem: Mesa, presidentes, órgãos, bancadas, estrutura ---------- */
function pessoaGrupoHTML(m) {
  const d = dados.deputados.find((x) => x.nome === m.nome) || m;
  return `<article class="grupo-pessoa">
    ${m.foto ? `<img src="${esc(m.foto)}" alt="Foto de ${esc(m.nome)}" loading="lazy">` : ""}
    <div>
      <span class="grupo-cargo">${esc(m.cargo)}</span>
      <span class="nome-linha">${nomeClicavel(m)}</span>
      ${seloSituacao(d)}
    </div>
  </article>`;
}

function renderGrupos() {
  const mesa = dados.mesa_diretora;
  if (mesa) {
    document.getElementById("mesa-bienio").textContent = `Biênio ${mesa.bienio}`;
    document.getElementById("lista-mesa").innerHTML =
      mesa.membros.map(pessoaGrupoHTML).join("");
    document.getElementById("mesa-fonte").innerHTML =
      `Cargos da notícia oficial de posse; foto, partido e situação cruzados com a lista atual de deputados. ` +
      `<a href="${esc(mesa.fonte_url)}" target="_blank" rel="noopener">Fonte oficial ↗</a>`;
  }

  document.getElementById("lista-presidentes").innerHTML = dados.comissoes.map((c) => {
    const pres = c.membros.find((m) => m.cargo === "presidente");
    const vice = c.membros.find((m) => m.cargo === "vice_presidente");
    const linha = (m, rotulo) => m ? `<div class="pres-linha">
        <span class="papel">${rotulo}</span>
        <span class="nome-linha">${nomeClicavel(m.titular)}</span>${selo(m.titular)}
        ${m.titular.situacao_deputado === "licenciado"
          ? `<span class="pres-assumindo">suplente assumindo: ${nomeClicavel(m.suplente)}</span>` : ""}
      </div>` : "";
    return `<article class="area-item presidente-item">
      <div class="area-nome"><button type="button" class="link-comissao" data-comissao="${esc(c.slug)}">${esc(c.nome)}</button>${linkOficial(c.url, `Página da comissão técnica permanente ${c.nome}`)}</div>
      ${linha(pres, "Presidente")}${linha(vice, "Vice-presidente")}
    </article>`;
  }).join("");
  document.getElementById("conta-presidentes").textContent = dados.comissoes.length;

  document.getElementById("lista-secretarios").innerHTML = dados.comissoes.map((c) => {
    const meta = [
      c.reuniao_ordinaria ? `Reunião ordinária: ${esc(c.reuniao_ordinaria)}` : "",
      c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
      c.telefone ? esc(c.telefone) : "",
    ].filter(Boolean).join(" · ");
    return `<article class="area-item secretario-item">
      <div class="area-nome"><button type="button" class="link-comissao" data-comissao="${esc(c.slug)}">${esc(c.nome)}</button>${linkOficial(c.url, `Página da comissão técnica permanente ${c.nome}`)}</div>
      <div class="pres-linha">
        <span class="papel">Secretário(a)</span>
        <span class="nome-linha">${c.secretario ? esc(c.secretario)
          : "Não nomeado na fonte oficial"}</span>
      </div>
      ${meta ? `<p class="meta">${meta}</p>` : ""}
    </article>`;
  }).join("");
  document.getElementById("conta-secretarios").textContent =
    dados.comissoes.filter((c) => c.secretario).length;

  document.getElementById("lista-orgaos").innerHTML = (dados.orgaos || []).map((o) =>
    `<article class="area-item orgao-item">
      <div class="area-nome">${esc(o.nome)}</div>
      <p class="meta">${esc(o.descricao)}</p>
      ${o.membros.map((m) => `<div class="pres-linha">
        <span class="papel">${esc(m.cargo)}</span>
        <span class="nome-linha">${nomeClicavel(m)}</span>${seloSituacao(dados.deputados.find((x) => x.nome === m.nome) || m)}
      </div>`).join("")}
      <p class="meta"><a href="${esc(o.fonte_url)}" target="_blank" rel="noopener">Fonte oficial ↗</a></p>
    </article>`).join("");

  /* Bancadas: tamanho, situação e peso de cada partido, só do que a
     fonte coletada sustenta (lista de deputados + comissões + Mesa). */
  const porPartido = new Map();
  const bancada = (partido) => {
    if (!porPartido.has(partido)) porPartido.set(partido, {
      partido, membros: [], licenciados: 0, suplentesExercicio: 0,
      cadeirasTitular: 0, cadeirasSuplente: 0, presidencias: 0,
      vicePresidencias: 0, suplentesAssumindo: new Set(), naMesa: 0,
    });
    return porPartido.get(partido);
  };
  for (const d of dados.deputados) {
    const b = bancada(d.partido || "Sem partido na fonte");
    b.membros.push(d);
    if (d.situacao === "licenciado") b.licenciados++;
    if (d.situacao.startsWith("suplente")) b.suplentesExercicio++;
  }
  for (const c of dados.comissoes) {
    for (const m of c.membros) {
      const bt = bancada(m.titular.partido || "Sem partido na fonte");
      const bs = bancada(m.suplente.partido || "Sem partido na fonte");
      bt.cadeirasTitular++; bs.cadeirasSuplente++;
      if (m.cargo === "presidente") bt.presidencias++;
      if (m.cargo === "vice_presidente") bt.vicePresidencias++;
      if (m.titular.situacao_deputado === "licenciado")
        bs.suplentesAssumindo.add(m.suplente.nome);
    }
  }
  for (const m of (dados.mesa_diretora?.membros || []))
    bancada(m.partido || "Sem partido na fonte").naMesa++;

  const bancadas = [...porPartido.values()]
    .sort((a, b) => b.membros.length - a.membros.length || a.partido.localeCompare(b.partido));
  const totalExercicio = dados.deputados.filter((d) => d.situacao !== "licenciado").length;
  document.getElementById("bancadas-resumo").textContent =
    `${bancadas.length} partidos · ${totalExercicio} deputados em exercício · ` +
    `maior bancada: ${bancadas[0].partido} (${bancadas[0].membros.length})`;
  document.getElementById("conta-bancadas").textContent = bancadas.length;

  document.getElementById("lista-bancadas").innerHTML = bancadas.map((b) => {
    const emExercicio = b.membros.length - b.licenciados;
    const pct = Math.round((emExercicio / totalExercicio) * 100);
    const numeros = [
      `<strong>${b.membros.length}</strong> na lista oficial`,
      `<strong>${emExercicio}</strong> em exercício (${pct}% da Casa)`,
      b.licenciados ? `<strong>${b.licenciados}</strong> licenciado${b.licenciados > 1 ? "s" : ""}` : "",
      b.suplentesExercicio ? `<strong>${b.suplentesExercicio}</strong> suplente${b.suplentesExercicio > 1 ? "s" : ""} em exercício` : "",
      b.suplentesAssumindo.size ? `<strong>${b.suplentesAssumindo.size}</strong> suplente${b.suplentesAssumindo.size > 1 ? "s" : ""} assumindo em comissões técnicas permanentes` : "",
      `<strong>${b.cadeirasTitular}</strong> cadeiras de titular em comissões técnicas permanentes`,
      b.presidencias ? `<strong>${b.presidencias}</strong> presidência${b.presidencias > 1 ? "s" : ""} de comissão técnica permanente` : "",
      b.vicePresidencias ? `<strong>${b.vicePresidencias}</strong> vice-presidência${b.vicePresidencias > 1 ? "s" : ""}` : "",
      b.naMesa ? `<strong>${b.naMesa}</strong> na Mesa Diretora` : "",
    ].filter(Boolean).join(" · ");
    return `<article class="area-item bancada-item">
      <div class="area-nome">${esc(b.partido)} <span class="contagem">${b.membros.length}</span></div>
      <div class="bancada-barra" role="img" aria-label="${esc(b.partido)}: ${emExercicio} de ${totalExercicio} deputados em exercício">
        <span style="width:${pct}%"></span>
      </div>
      <p class="bancada-numeros">${numeros}</p>
      <p class="bancada-nomes">${b.membros.map((d) =>
        `${nomeClicavel(d)}${d.situacao === "licenciado" ? ' <span class="selo licenciado">Licenciado</span>'
          : d.situacao.startsWith("suplente") ? ' <span class="selo assumindo">Suplente em exercício</span>' : ""}`
      ).join(" · ")}</p>
    </article>`;
  }).join("");
}


/* Estrutura administrativa: quem dirige cada unidade, por hierarquia. */
function renderEstrutura() {
  const e = dados.estrutura_administrativa;
  if (!e) return;
  const termo = normalizar(document.getElementById("busca-estrutura").value.trim());
  document.getElementById("conta-estrutura").textContent =
    `${e.gestores_nomeados} gestores nomeados · ${e.unidades} unidades`;
  document.getElementById("lista-estrutura").innerHTML = e.grupos.map((g) => {
    const unidades = g.unidades.filter((u) => !termo ||
      normalizar([u.unidade, u.nome, u.cargo, u.email].join(" ")).includes(termo));
    if (!unidades.length) return "";
    return `<h3 class="area-grupo">${esc(g.grupo)}</h3>
    <div class="area-grade">${unidades.map((u) => `
      <article class="area-item unidade-item${u.nome ? "" : " sem-gestor"}">
        <div class="unidade-topo">
          ${u.foto ? `<img src="${esc(u.foto)}" alt="Foto de ${esc(u.nome)}" loading="lazy">` : ""}
          <div>
            <div class="area-nome">${esc(u.unidade)}</div>
            ${u.nome
              ? `<p class="unidade-gestor"><strong>${esc(u.nome)}</strong>
                 <span class="meta">${esc(u.cargo || "")}</span></p>
                 ${u.vice ? `<p class="meta">Vice-presidente: ${esc(u.vice)}</p>` : ""}
                 <p class="meta">${[
                   u.email ? `<a href="mailto:${esc(u.email)}">${esc(u.email)}</a>` : "",
                   u.telefone ? esc(u.telefone) : "",
                 ].filter(Boolean).join(" · ")}</p>`
              : `<p class="meta">Gestor não nomeado nas páginas oficiais coletadas.</p>`}
          </div>
        </div>
        ${u.fonte_url ? `<p class="meta"><a href="${esc(u.fonte_url)}" target="_blank" rel="noopener">Fonte oficial ↗</a></p>` : ""}
      </article>`).join("")}</div>`;
  }).join("") || `<p class="meta">Nada encontrado para essa busca na estrutura.</p>`;
  document.getElementById("estrutura-fonte").innerHTML =
    `Gestores da página oficial de Estrutura Administrativa` +
    (e.fonte_atualizada_em ? ` (atualizada pela ALECE em ${esc(e.fonte_atualizada_em)})` : "") +
    ` e das páginas oficiais das unidades; hierarquia da resolução de estrutura organizacional. ` +
    `<a href="${esc(e.fonte_url)}" target="_blank" rel="noopener">Fonte oficial ↗</a>`;
}

function abrirComissao(slug) {
  document.getElementById("painel").classList.add("oculto");
  abertas.add(slug);
  rolagemProgramada = Date.now() + 1200;
  irPara("comissoes", "lista-comissoes", false);
  const card = document.querySelector(`[data-slug="${CSS.escape(slug)}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function render() {
  marcarNavegacao();
  /* Só as seções do ambiente atual aparecem; as dos outros somem. */
  document.querySelectorAll("main section[data-ambiente]").forEach((s) =>
    s.classList.toggle("oculto", s.dataset.ambiente !== ambiente));
  const aviso = document.getElementById("aviso");
  aviso.classList.toggle("oculto",
    !(ambiente === "comissoes" || ambiente === "deputados") || !aviso.dataset.pronto);
  if (!dados) return;
  const termo = normalizar(document.getElementById("busca").value.trim());

  const comissoes = dados.comissoes.filter((c) => !termo ||
    normalizar(c.nome + " " + c.membros.map((m) =>
      (c.secretario || "") + " " + m.titular.nome + " " + m.suplente.nome + " " +
      (m.titular.partido || "") + " " + (m.suplente.partido || "")).join(" ")).includes(termo));
  const deputados = dados.deputados.filter((d) => !termo ||
    normalizar(d.nome + " " + (d.partido || "") + " " + d.situacao).includes(termo));

  document.getElementById("lista-comissoes").innerHTML = comissoes.map(cardComissao).join("");
  document.getElementById("lista-deputados").innerHTML = deputados.map(cardDeputado).join("");
  document.getElementById("vazio").classList.toggle("oculto",
    ambiente === "comissoes" ? comissoes.length > 0
    : ambiente === "deputados" ? deputados.length > 0 : true);
}

fetch("data/dados.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => {
    dados = d;
    const r = d.resumo || {};
    const licenciados = d.deputados.filter((x) => x.situacao === "licenciado").length;
    const suplentes = d.deputados.filter((x) => x.situacao.startsWith("suplente")).length;
    document.getElementById("n-comissoes").textContent = d.comissoes.length;
    document.getElementById("n-exercicio").textContent = d.deputados.length - licenciados;
    document.getElementById("n-licenciados").textContent = licenciados;
    document.getElementById("n-suplentes").textContent = suplentes;
    document.getElementById("resumo").textContent =
      `Dados conferidos na fonte oficial em ${new Date(d.conferido_em).toLocaleString("pt-BR")} · ` +
      `${d.deputados.length} deputados acompanhados`;
    const aviso = document.getElementById("aviso");
    if (r.cadeiras_titular_licenciado || r.pessoas_suplentes_em_exercicio_em_comissoes) {
      aviso.innerHTML =
        `<strong>Atenção às substituições:</strong> ` +
        `${r.cadeiras_titular_licenciado ?? 0} cadeiras de comissão técnica permanente estão com o titular licenciado e ` +
        `${r.pessoas_suplentes_em_exercicio_em_comissoes ?? 0} suplentes assumindo. ` +
        `<a href="#licenciados">Ver quem são</a>`;
      aviso.dataset.pronto = "1";
    }
    document.getElementById("fonte").textContent =
      `Fonte: ${d.fonte} · conferido em ${new Date(d.conferido_em).toLocaleString("pt-BR")}`;
    document.getElementById("limites").textContent = (d.limites || []).join(" ");
    renderGrupos();
    renderEstrutura();
    renderAreas();
    const secaoInicial = location.hash.replace("#", "");
    if (AMBIENTE_DA_SECAO[secaoInicial]) {
      rolagemProgramada = Date.now() + 1200;
      irPara(AMBIENTE_DA_SECAO[secaoInicial], secaoInicial);
    } else {
      render();
      observarSecoes();
    }
  })
  .catch(() => {
    document.getElementById("resumo").textContent =
      "Não foi possível carregar os dados agora. Tente recarregar a página.";
  });

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") document.getElementById("painel").classList.add("oculto");
});
document.getElementById("busca").addEventListener("input", () => {
  /* A busca é de comissões/deputados: fora desses ambientes, ela
     leva pra Comissões em vez de filtrar uma lista invisível. */
  if (ambiente !== "comissoes" && ambiente !== "deputados")
    irPara("comissoes", "lista-comissoes", false);
  else render();
});
document.getElementById("busca-estrutura").addEventListener("input", renderEstrutura);
document.querySelectorAll(".abas button[data-ambiente]").forEach((b) =>
  b.addEventListener("click", () => {
    rolagemProgramada = Date.now() + 1200;
    irPara(b.dataset.ambiente);
  }));
document.getElementById("atalhos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-secao]");
  if (!b) return;
  rolagemProgramada = Date.now() + 1200;
  irPara(ambiente, b.dataset.secao);
});
window.addEventListener("hashchange", () => {
  const secao = location.hash.replace("#", "");
  if (AMBIENTE_DA_SECAO[secao] && secao !== secaoAtual) {
    rolagemProgramada = Date.now() + 1200;
    irPara(AMBIENTE_DA_SECAO[secao], secao);
  }
});
document.body.addEventListener("click", (e) => {
  const ancora = e.target.closest('a[href^="#"]');
  if (ancora) {
    const secao = ancora.getAttribute("href").slice(1);
    if (AMBIENTE_DA_SECAO[secao]) {
      e.preventDefault();
      rolagemProgramada = Date.now() + 1200;
      irPara(AMBIENTE_DA_SECAO[secao], secao);
      return;
    }
  }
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
