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
import unicodedata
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


def chave_nome(nome: str) -> str:
    sem_acento = unicodedata.normalize("NFD", nome).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", sem_acento.lower().strip())


def cruzar(comissoes: list[dict], deputados: list[dict]) -> dict:
    """Cruza a situação do deputado com cada cadeira de comissão.

    Situação real de cada cadeira, só com o que a fonte sustenta:
    - titular licenciado: a cadeira está com o titular afastado; o
      suplente pareado na composição oficial é quem assume a cadeira na comissão — suplente assumindo.
    - pessoa que é "suplente em exercício" na lista de deputados e
      aparece como titular (ou suplente) de comissão: está na comissão
      como suplente assumindo, porque é suplente em exercício na Assembleia.
    - suplente licenciado: a suplência da cadeira está vaga na prática.

    Limite da fonte: a ALECE não publica, nas páginas coletadas, quem
    cada suplente em exercício substitui na Assembleia. Nenhum vínculo
    desse tipo é inventado aqui.
    """
    por_nome = {chave_nome(d["nome"]): d for d in deputados}
    sem_cadastro = []
    for d in deputados:
        d["comissoes"] = []

    def enriquecer(pessoa: dict, papel: str) -> dict:
        dep = por_nome.get(chave_nome(pessoa["nome"]))
        if dep is None:
            sem_cadastro.append(pessoa["nome"])
            pessoa.update(
                situacao_deputado="não consta na lista de deputados",
                condicao=f"{papel} sem cadastro na lista de deputados",
                suplente_em_exercicio=False,
                foto=None,
                url=None,
            )
            return pessoa
        situacao = dep["situacao"]
        suplente_em_exercicio = situacao == "suplente em exercício"
        if situacao == "licenciado":
            condicao = f"{papel} licenciado"
        elif suplente_em_exercicio:
            condicao = f"{papel} — suplente assumindo (suplente em exercício)"
        else:
            condicao = f"{papel} em exercício"
        pessoa.update(
            situacao_deputado=situacao,
            condicao=condicao,
            suplente_em_exercicio=suplente_em_exercicio,
            foto=dep["foto"],
            url=dep["url"],
        )
        return pessoa

    resumo = {
        "cadeiras": 0,
        "cadeiras_titular_licenciado": 0,
        "cadeiras_com_suplente_assumindo": 0,
        "cadeiras_suplente_licenciado": 0,
        "pessoas_suplentes_em_exercicio_em_comissoes": 0,
        "licenciados_em_comissoes": 0,
    }
    for comissao in comissoes:
        alertas = []
        for membro in comissao["membros"]:
            titular = enriquecer(membro["titular"], "titular")
            suplente = enriquecer(membro["suplente"], "suplente")
            resumo["cadeiras"] += 1
            # Quem ocupa de fato a cadeira hoje, segundo a fonte.
            if titular["situacao_deputado"] == "licenciado":
                resumo["cadeiras_titular_licenciado"] += 1
                if suplente["situacao_deputado"] == "licenciado":
                    estado = "titular e suplente licenciados"
                    ocupante = None
                    nota = ("Titular e suplente licenciados: a fonte não "
                            "mostra quem ocupa a cadeira.")
                else:
                    estado = "titular licenciado, suplente assumindo"
                    ocupante = suplente["nome"]
                    suplente["suplente_assumindo"] = True
                    nota = (f"{titular['nome']} está de licença; "
                            f"{suplente['nome']}, suplente da comissão, "
                            "assume a cadeira.")
                alertas.append({"tipo": "titular_licenciado", "nota": nota})
            elif titular["suplente_em_exercicio"]:
                estado = "titular — suplente assumindo (suplente em exercício)"
                ocupante = titular["nome"]
                nota = (f"{titular['nome']} ocupa a cadeira como titular, "
                        "mas é suplente em exercício na Assembleia: "
                        "está como suplente assumindo na comissão.")
                alertas.append({"tipo": "suplente_assumindo", "nota": nota})
            else:
                estado = "titular em exercício"
                ocupante = titular["nome"]
                nota = None
            if suplente["situacao_deputado"] == "licenciado" and \
                    titular["situacao_deputado"] != "licenciado":
                resumo["cadeiras_suplente_licenciado"] += 1
                alertas.append({
                    "tipo": "suplente_licenciado",
                    "nota": (f"{suplente['nome']}, suplente da cadeira, "
                             "está de licença."),
                })
            if suplente["suplente_em_exercicio"] and not suplente.get("suplente_assumindo"):
                alertas.append({
                    "tipo": "suplente_assumindo",
                    "nota": (f"{suplente['nome']} é suplente da cadeira e "
                             "suplente em exercício na Assembleia: "
                             "suplente assumindo também na comissão."),
                })
            membro["estado_cadeira"] = estado
            membro["ocupante_atual"] = ocupante
            membro["nota"] = nota
            if titular["suplente_em_exercicio"] or suplente["suplente_em_exercicio"] or \
                    titular["situacao_deputado"] == "licenciado":
                resumo["cadeiras_com_suplente_assumindo"] += 1
            for papel, pessoa in (("titular", titular), ("suplente", suplente)):
                dep = por_nome.get(chave_nome(pessoa["nome"]))
                if dep is not None:
                    dep["comissoes"].append({
                        "comissao": comissao["nome"],
                        "slug": comissao["slug"],
                        "cargo": membro["cargo"],
                        "papel": papel,
                        "condicao": pessoa["condicao"],
                        "estado_cadeira": estado,
                    })
        comissao["alertas"] = alertas
        comissao["resumo"] = {
            "cadeiras": len(comissao["membros"]),
            "titular_licenciado": sum(
                1 for m in comissao["membros"]
                if m["titular"]["situacao_deputado"] == "licenciado"),
            "suplentes_assumindo": sum(
                1 for m in comissao["membros"]
                for p in (m["titular"], m["suplente"]) if p["suplente_em_exercicio"]),
            "licenciados": sum(
                1 for m in comissao["membros"]
                for p in (m["titular"], m["suplente"])
                if p["situacao_deputado"] == "licenciado"),
        }
    suplentes_exercicio = {chave_nome(m[p]["nome"]) for c in comissoes
                   for m in c["membros"] for p in ("titular", "suplente")
                   if m[p]["suplente_em_exercicio"]}
    licenciados = {chave_nome(m[p]["nome"]) for c in comissoes
                   for m in c["membros"] for p in ("titular", "suplente")
                   if m[p]["situacao_deputado"] == "licenciado"}
    resumo["pessoas_suplentes_em_exercicio_em_comissoes"] = len(suplentes_exercicio)
    resumo["licenciados_em_comissoes"] = len(licenciados)
    resumo["membros_sem_cadastro"] = sorted(set(sem_cadastro))
    return resumo


# Mesa Diretora e órgãos da Casa: a ALECE não publica uma página de
# composição viva desses grupos; os cargos vêm das notícias oficiais de
# posse/anúncio (fonte_url em cada grupo) e a cada coleta são cruzados
# com a lista atual de deputados (foto, partido e situação de hoje).
# Se um nome sair da lista de deputados, a coleta falha alto.
MESA_DIRETORA = {
    "bienio": "2025-2026",
    "fonte_url": "https://www.al.ce.gov.br/noticias/48437-presidente-da-alece-enfatiza-compromisso-democratico-em-posse-da-nova-mesa-diretora",
    "membros": [
        ("Presidente da Assembleia", "Romeu Aldigueri"),
        ("1º vice-presidente", "Danniel Oliveira"),
        ("2ª vice-presidente", "Larissa Gaspar"),
        ("1º secretário", "De Assis Diniz"),
        ("2º secretário", "Jeová Mota"),
        ("3º secretário", "Felipe Mota"),
        ("4º secretário", "João Jaime"),
        ("1ª suplente da Mesa", "Luana Régia"),
        ("2ª suplente da Mesa", "Emilia Pessoa"),
        ("3º suplente da Mesa", "David Durand"),
    ],
}

ORGAOS = [
    {
        "nome": "Corregedoria",
        "descricao": "Acompanha o desempenho administrativo da Casa, a ordem e a disciplina.",
        "fonte_url": "https://www.al.ce.gov.br/index.php/paginas/194-corregedoria",
        "membros": [("Corregedor", "Lucílvio Girão"),
                    ("Corregedor substituto", "De Assis Diniz")],
    },
    {
        "nome": "Ouvidoria Parlamentar",
        "descricao": "Canal do cidadão com a Assembleia: recebe manifestações e fiscaliza procedimentos.",
        "fonte_url": "https://www.al.ce.gov.br/noticias/47118-ouvidoria-parlamentar-fortalece-interlocucao-da-alece-com-cidadao",
        "membros": [("Ouvidor parlamentar", "Leonardo Pinheiro"),
                    ("Ouvidora substituta", "Jô Farias")],
    },
    {
        "nome": "Conselho de Ética Parlamentar",
        "descricao": "Aprecia representações e denúncias contra parlamentares.",
        "fonte_url": "https://portaldoservidor.al.ce.gov.br/noticias/composicao-dos-orgaos-da-alece-e-anunciada",
        "membros": [("Presidente", "Fernando Hugo"),
                    ("Vice-presidente", "Alysson Aguiar"),
                    ("Ouvidor do Conselho", "Marcos Sobreira")],
    },
    {
        "nome": "Secretaria de Defesa das Prerrogativas Parlamentares",
        "descricao": "Defende as prerrogativas do mandato parlamentar.",
        "fonte_url": "https://portaldoservidor.al.ce.gov.br/noticias/composicao-dos-orgaos-da-alece-e-anunciada",
        "membros": [("Secretário", "Ap Luiz Henrique"),
                    ("Secretário adjunto", "Marcos Sobreira"),
                    ("Secretário adjunto", "Firmo Camurça"),
                    ("Secretário adjunto", "Agenor Neto"),
                    ("Secretária adjunta", "Dra. Silvana")],
    },
]


def montar_grupos(deputados: list[dict]) -> tuple[dict, list[dict]]:
    """Enriquece Mesa e órgãos com foto/partido/situação atuais."""
    por_nome = {chave_nome(d["nome"]): d for d in deputados}

    def membro(cargo: str, nome: str) -> dict:
        dep = por_nome.get(chave_nome(nome))
        if dep is None:
            raise SystemExit(
                f"FALHA: {nome} ({cargo}) não consta na lista atual de "
                "deputados. Mesa/órgão pode ter mudado; nada gravado."
            )
        return {"cargo": cargo, "nome": dep["nome"], "partido": dep["partido"],
                "situacao": dep["situacao"], "foto": dep["foto"], "url": dep["url"]}

    mesa = {**MESA_DIRETORA,
            "membros": [membro(c, n) for c, n in MESA_DIRETORA["membros"]]}
    orgaos = [{**o, "membros": [membro(c, n) for c, n in o["membros"]]}
              for o in ORGAOS]
    return mesa, orgaos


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
    def indice_grupo(d, chave):
        g = d.get(chave)
        if isinstance(g, dict):
            return {m["cargo"]: m["nome"] for m in g.get("membros", [])}
        return {}
    ma, mb = indice_grupo(anterior, "mesa_diretora"), indice_grupo(novo, "mesa_diretora")
    if ma and ma != mb:
        for cargo in sorted(set(ma) | set(mb)):
            if ma.get(cargo) != mb.get(cargo):
                linhas.append(f"Mesa Diretora, {cargo}: saiu {ma.get(cargo)}, entrou {mb.get(cargo)}")
    elif mb and not ma:
        linhas.append("Mesa Diretora incluída no acompanhamento.")
    ra, rb = anterior.get("resumo"), novo.get("resumo")
    if rb and ra != rb:
        if not ra:
            linhas.append(
                "Cruzamento deputados x comissões incluído: "
                f"{rb['cadeiras']} cadeiras, "
                f"{rb['cadeiras_titular_licenciado']} com titular licenciado, "
                f"{rb['pessoas_suplentes_em_exercicio_em_comissoes']} suplentes em exercício em comissões.")
        else:
            for campo in ("cadeiras_titular_licenciado", "cadeiras_com_suplente_assumindo",
                          "pessoas_suplentes_em_exercicio_em_comissoes", "licenciados_em_comissoes"):
                if ra.get(campo) != rb.get(campo):
                    linhas.append(f"Resumo {campo}: {ra.get(campo)} -> {rb.get(campo)}")
    return linhas


def main() -> int:
    somente_conferir = "--check" in sys.argv
    comissoes = [coletar_comissao(c) for c in descobrir_comissoes()]
    deputados = coletar_deputados()
    resumo = cruzar(comissoes, deputados)
    mesa_diretora, orgaos = montar_grupos(deputados)
    agora = datetime.now(timezone(timedelta(hours=-3))).isoformat(timespec="seconds")
    novo = {
        "fonte": "Assembleia Legislativa do Ceará (al.ce.gov.br)",
        "conferido_em": agora,
        "comissoes": comissoes,
        "deputados": deputados,
        "mesa_diretora": mesa_diretora,
        "orgaos": orgaos,
        "resumo": resumo,
        "limites": [
            "A fonte oficial não diz, nas páginas coletadas, quem cada "
            "suplente em exercício substitui na Assembleia; nenhum "
            "vínculo desse tipo é afirmado aqui.",
            "Titular licenciado com suplente assumindo "
            "é leitura do pareamento oficial titular/suplente cruzado "
            "com a situação na lista de deputados; o ato formal sai no "
            "DOALECE.",
            "Afastamentos e substituições só aparecem depois que a "
            "própria Assembleia atualiza as páginas oficiais.",
        ],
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
    if not mudancas:
        mudancas = ["Conteúdo normalizado mudou sem linha específica de "
                    "diff (ex.: texto das notas do cruzamento)."]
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
