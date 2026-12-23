#!/usr/bin/env python3
"""Coletor da composição da ALECE — fonte oficial al.ce.gov.br.

Lê o índice de comissões, a página e a composição de cada comissão e a
página de deputados. Normaliza e grava data/dados.json.

Regras de segurança:
- Se o layout mudar ou vier dado de menos, falha alto (exit 1) e NÃO
  sobrescreve o dados.json anterior. Nunca publica vazio.
- Compara o snapshot novo com o anterior (hash do conteúdo normalizado,
  sem o carimbo de data). Divergência gera diff legível em
  data/mudancas.md e no terminal — nunca sobrescreve em silêncio.

Uso:
  python3 coletor.py           # coleta, registra mudança e grava
  python3 coletor.py --check   # só confere; exit 2 se houver divergência
"""
import hashlib
import html as html_mod
import json
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://www.al.ce.gov.br"
INDICE_COMISSOES = f"{BASE}/paginas/comissoes?menu=142"
PAGINA_DEPUTADOS = f"{BASE}/deputados"
UA = "composicao-alece/1.0 (+https://github.com/antonylima/composicao-alece)"
RAIZ = Path(__file__).resolve().parent
ARQ_DADOS = RAIZ / "data" / "dados.json"
ARQ_MUDANCAS = RAIZ / "data" / "mudancas.md"

MIN_COMISSOES = 15
MIN_DEPUTADOS = 40


def buscar(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", "replace")


def texto(fragmento: str) -> str:
    fragmento = re.sub(r"<script.*?</script>|<style.*?</style>", "", fragmento, flags=re.S)
    limpo = re.sub(r"<[^>]+>", " ", fragmento)
    return re.sub(r"\s+", " ", html_mod.unescape(limpo)).strip()


def nome_partido(bruto: str) -> dict:
    bruto = re.sub(r"^(Titular|Suplente):\s*", "", bruto.strip())
    if "," in bruto:
        nome, partido = bruto.rsplit(",", 1)
        return {"nome": nome.strip(), "partido": partido.strip()}
    return {"nome": bruto, "partido": None}


def descobrir_comissoes() -> list[dict]:
    pagina = buscar(INDICE_COMISSOES)
    achadas: dict[str, str] = {}
    for url, _slug, rotulo in re.findall(
        r'href="([^"]*?/comissoes-permanentes/([a-z0-9-]+))"[^>]*>(.*?)</a>', pagina, re.S
    ):
        slug = url.rsplit("/", 1)[-1]
        nome = texto(rotulo)
        # o índice repete os links; fica o nome mais completo
        if slug not in achadas or len(nome) > len(achadas[slug]):
            achadas[slug] = nome
    comissoes = [{"slug": s, "nome": n} for s, n in sorted(achadas.items())]
    if len(comissoes) < MIN_COMISSOES:
        raise SystemExit(
            f"FALHA: índice trouxe só {len(comissoes)} comissões "
            f"(mínimo {MIN_COMISSOES}). Layout pode ter mudado; nada gravado."
        )
    return comissoes


def coletar_comissao(comissao: dict) -> dict:
    slug = comissao["slug"]
    url = f"{BASE}/comissoes-permanentes/{slug}"
    pagina = texto(buscar(url))

    def campo(padrao: str):
        m = re.search(padrao, pagina)
        return m.group(1).strip() if m else None

    presidente = campo(r"Presidente:\s*([^,]+,\s*[^ ]+?)\s+Vice-Presidente:")
    vice = campo(r"Vice-Presidente:\s*([^,]+,\s*[^ ]+?)\s+Composição:")
    secretario = campo(r"Secretário\(a\);?\s*(.+?)\s+E-mail")
    email = campo(r"E-mail\s*([\w.+-]+@[\w.-]+)")
    telefone = campo(r"Telefone:\s*(\(\d{2}\)\s*[\d-]+)")
    reuniao = campo(r"Reuniões Ordinárias\s*(.+?)\s+(?:Mapa do site|ATIVIDADES|Campos temáticos)")

    composicao_html = buscar(f"{url}/composicao")
    tabelas = re.findall(r"<table.*?</table>", composicao_html, re.S)
    if not tabelas:
        raise SystemExit(f"FALHA: {slug}/composicao sem tabela. Nada gravado.")
    membros, secao = [], None
    for linha in re.findall(r"<tr.*?</tr>", tabelas[0], re.S):
        celulas = [texto(c) for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", linha, re.S)]
        uteis = [c for c in celulas if c]
        if not uteis:
            continue
        rotulo = uteis[0].upper()
        if rotulo in ("PRESIDENTE", "VICE-PRESIDENTE", "MEMBROS"):
            secao = rotulo.lower().replace("-", "_")
            continue
        if rotulo.startswith("ESPAÇO") or len(uteis) < 2:
            continue
        membros.append(
            {
                "cargo": secao or "membro",
                "titular": nome_partido(uteis[0]),
                "suplente": nome_partido(uteis[1]),
            }
        )
    if not presidente or len(membros) < 3:
        raise SystemExit(
            f"FALHA: comissão {slug} veio incompleta "
            f"(presidente={presidente!r}, membros={len(membros)}). Nada gravado."
        )
    return {
        **comissao,
        "url": url,
        "presidente": nome_partido(presidente),
        "vice_presidente": nome_partido(vice) if vice else None,
        "secretario": secretario,
        "email": email,
        "telefone": telefone,
        "reuniao_ordinaria": reuniao,
        "membros": membros,
    }


def coletar_deputados() -> list[dict]:
    pagina = buscar(PAGINA_DEPUTADOS)
    corte = pagina.find("Suplentes em Exercício")
    if corte < 0:
        raise SystemExit("FALHA: página de deputados sem a seção de suplentes. Nada gravado.")
    deputados = []
    padrao = re.compile(
        r'class="deputado_card( licenciado)?[^"]*".*?'
        r'<img[^>]+src="([^"]+)"[^>]*>.*?'
        r'deputado_card--nome[^>]*>\s*<a href="([^"]+)">(.*?)</a>.*?'
        r'deputado_card--partido[^>]*>(.*?)</p>',
        re.S,
    )
    for m in padrao.finditer(pagina):
        licenciado = bool(m.group(1))
        suplente = m.start() > corte
        deputados.append(
            {
                "nome": texto(m.group(4)),
                "partido": texto(m.group(5)) or None,
                "situacao": (
                    "suplente em exercício"
                    if suplente
                    else "licenciado" if licenciado else "em exercício"
                ),
                "foto": m.group(2),
                "url": m.group(3),
            }
        )
    if len(deputados) < MIN_DEPUTADOS:
        raise SystemExit(
            f"FALHA: página trouxe só {len(deputados)} deputados "
            f"(mínimo {MIN_DEPUTADOS}). Nada gravado."
        )
    return sorted(deputados, key=lambda d: d["nome"])


def hash_conteudo(dados: dict) -> str:
    copia = {k: v for k, v in dados.items() if k not in ("conferido_em", "hash")}
    bruto = json.dumps(copia, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(bruto.encode("utf-8")).hexdigest()


def diff_legivel(anterior: dict, novo: dict) -> list[str]:
    linhas = []
    def indice_comissoes(d):
        return {c["slug"]: c for c in d.get("comissoes", [])}
    antes, agora = indice_comissoes(anterior), indice_comissoes(novo)
    for slug in sorted(set(agora) - set(antes)):
        linhas.append(f"Comissão nova no índice: {agora[slug]['nome']}")
    for slug in sorted(set(antes) - set(agora)):
        linhas.append(f"Comissão saiu do índice: {antes[slug]['nome']}")
    for slug in sorted(set(antes) & set(agora)):
        a, b = antes[slug], agora[slug]
        if a["presidente"] != b["presidente"]:
            linhas.append(
                f"{b['nome']}: presidente saiu {a['presidente']['nome']}, "
                f"entrou {b['presidente']['nome']}"
            )
        def pares(c):
            return {
                (m["titular"]["nome"], m["suplente"]["nome"]) for m in c["membros"]
            }
        for titular, suplente in sorted(pares(a) - pares(b)):
            linhas.append(f"{b['nome']}: saiu titular {titular} (suplente {suplente})")
        for titular, suplente in sorted(pares(b) - pares(a)):
            linhas.append(f"{b['nome']}: entrou titular {titular} (suplente {suplente})")
    def indice_deps(d):
        return {d_["nome"]: d_["situacao"] for d_ in d.get("deputados", [])}
    da, db = indice_deps(anterior), indice_deps(novo)
    for nome in sorted(set(db) - set(da)):
        linhas.append(f"Deputado entrou na lista: {nome} ({db[nome]})")
    for nome in sorted(set(da) - set(db)):
        linhas.append(f"Deputado saiu da lista: {nome} (era {da[nome]})")
    for nome in sorted(set(da) & set(db)):
        if da[nome] != db[nome]:
            linhas.append(f"{nome}: situação mudou de {da[nome]} para {db[nome]}")
    return linhas


def main() -> int:
    somente_conferir = "--check" in sys.argv
    comissoes = [coletar_comissao(c) for c in descobrir_comissoes()]
    deputados = coletar_deputados()
    agora = datetime.now(timezone(timedelta(hours=-3))).isoformat(timespec="seconds")
    novo = {
        "fonte": "Assembleia Legislativa do Ceará (al.ce.gov.br)",
        "conferido_em": agora,
        "comissoes": comissoes,
        "deputados": deputados,
    }
    novo["hash"] = hash_conteudo(novo)

    anterior = None
    if ARQ_DADOS.exists():
        anterior = json.loads(ARQ_DADOS.read_text(encoding="utf-8"))

    if anterior and anterior.get("hash") == novo["hash"]:
        print(f"Sem mudança: {len(comissoes)} comissões, {len(deputados)} deputados.")
        if not somente_conferir:
            # atualiza só o carimbo de conferência
            anterior["conferido_em"] = agora
            ARQ_DADOS.write_text(
                json.dumps(anterior, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
        return 0

    mudancas = diff_legivel(anterior, novo) if anterior else ["Primeira coleta."]
    print(f"Divergência detectada ({len(mudancas)} linha(s)):")
    for linha in mudancas:
        print(f"  - {linha}")
    if somente_conferir:
        return 2

    ARQ_DADOS.parent.mkdir(parents=True, exist_ok=True)
    ARQ_DADOS.write_text(
        json.dumps(novo, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    registro = f"\n## {agora}\n\n" + "\n".join(f"- {l}" for l in mudancas) + "\n"
    if not ARQ_MUDANCAS.exists():
        ARQ_MUDANCAS.write_text(
            "# Mudanças detectadas na fonte oficial\n\n"
            "Cada conferência que encontra divergência registra aqui o que mudou. "
            "Nada é sobrescrito em silêncio.\n",
            encoding="utf-8",
        )
    with ARQ_MUDANCAS.open("a", encoding="utf-8") as f:
        f.write(registro)
    print(f"Gravado: {len(comissoes)} comissões, {len(deputados)} deputados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
