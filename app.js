"use strict";

const normalizar = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

let dados = null;
let aba = "comissoes";

function pessoa(p) {
  if (!p) return "—";
  return `${esc(p.nome)}${p.partido ? ` <span class="partido">(${esc(p.partido)})</span>` : ""}`;
}

function cardComissao(c) {
  const linhas = c.membros.map((m) => {
    const cargo = m.cargo === "presidente" ? "Presidente"
      : m.cargo === "vice_presidente" ? "Vice-presidente" : "";
    return `<tr>
      <td>${cargo ? `<span class="cargo">${cargo}</span><br>` : ""}${pessoa(m.titular)}</td>
      <td>${pessoa(m.suplente)}</td>
    </tr>`;
  }).join("");
  const meta = [
    c.reuniao_ordinaria ? `Reunião ordinária: ${esc(c.reuniao_ordinaria)}` : "",
    c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "",
    c.telefone ? esc(c.telefone) : "",
    c.secretario ? `Secretário(a): ${esc(c.secretario)}` : "",
  ].filter(Boolean).join(" · ");
  return `<article class="card" data-busca="${esc(normalizar(
    c.nome + " " + c.membros.map((m) => m.titular.nome + " " + m.suplente.nome + " " +
      (m.titular.partido || "") + " " + (m.suplente.partido || "")).join(" ")
  ))}">
    <h2><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.nome)}</a></h2>
    ${meta ? `<p class="meta">${meta}</p>` : ""}
    <table><thead><tr><th>Titular</th><th>Suplente</th></tr></thead>
    <tbody>${linhas}</tbody></table>
  </article>`;
}

function cardDeputado(d) {
  const classe = d.situacao === "licenciado" ? "licenciado"
    : d.situacao.startsWith("suplente") ? "suplente" : "";
  return `<article class="card deputado" data-busca="${esc(normalizar(
    d.nome + " " + (d.partido || "") + " " + d.situacao
  ))}">
    <img src="${esc(d.foto)}" alt="Foto de ${esc(d.nome)}" loading="lazy">
    <div>
      <h2><a href="${esc(d.url)}" target="_blank" rel="noopener" style="color:var(--verde);text-decoration:none">${esc(d.nome)}</a></h2>
      <p class="meta">${esc(d.partido || "")}</p>
      <span class="selo ${classe}">${esc(d.situacao)}</span>
    </div>
  </article>`;
}

function aplicarBusca() {
  const termo = normalizar(document.getElementById("busca").value.trim());
  const secao = document.getElementById(aba === "comissoes" ? "lista-comissoes" : "lista-deputados");
  let visiveis = 0;
  secao.querySelectorAll(".card").forEach((card) => {
    const mostra = !termo || card.dataset.busca.includes(termo);
    card.classList.toggle("oculto", !mostra);
    if (mostra) visiveis++;
  });
  document.getElementById("vazio").classList.toggle("oculto", visiveis > 0);
}

function trocarAba(nova) {
  aba = nova;
  document.getElementById("aba-comissoes").classList.toggle("ativa", aba === "comissoes");
  document.getElementById("aba-deputados").classList.toggle("ativa", aba === "deputados");
  document.getElementById("lista-comissoes").classList.toggle("oculto", aba !== "comissoes");
  document.getElementById("lista-deputados").classList.toggle("oculto", aba !== "deputados");
  aplicarBusca();
}

fetch("data/dados.json")
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => {
    dados = d;
    const quando = new Date(d.conferido_em).toLocaleString("pt-BR");
    document.getElementById("fonte").textContent =
      `Fonte: ${d.fonte} · conferido em ${quando} · ${d.comissoes.length} comissões · ${d.deputados.length} deputados na lista`;
    document.getElementById("lista-comissoes").innerHTML = d.comissoes.map(cardComissao).join("");
    document.getElementById("lista-deputados").innerHTML = d.deputados.map(cardDeputado).join("");
    aplicarBusca();
  })
  .catch(() => {
    document.getElementById("fonte").textContent =
      "Não foi possível carregar os dados agora. Tente recarregar a página.";
  });

document.getElementById("busca").addEventListener("input", aplicarBusca);
document.getElementById("aba-comissoes").addEventListener("click", () => trocarAba("comissoes"));
document.getElementById("aba-deputados").addEventListener("click", () => trocarAba("deputados"));
