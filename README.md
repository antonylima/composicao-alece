# Composição da ALECE

Site simples, de utilidade pública, para a população acompanhar em cards:

- a composição das **comissões técnicas permanentes** da Assembleia
  Legislativa do Ceará (presidente, vice, titulares e suplentes, partido,
  e-mail, telefone e dia/hora da reunião ordinária);
- a **lista de deputados em exercício**, incluindo suplentes em exercício
  e titulares licenciados, marcados como tais.

Projeto independente. Não é site oficial da Assembleia.

## Fonte

Tudo vem da fonte oficial, [al.ce.gov.br](https://www.al.ce.gov.br):

- índice de comissões: `https://www.al.ce.gov.br/paginas/comissoes?menu=142`
- cada comissão: `https://www.al.ce.gov.br/comissoes-permanentes/<slug>`
  e a composição em `.../<slug>/composicao`
- deputados: `https://www.al.ce.gov.br/deputados`

A lista de comissões é **descoberta** no índice a cada coleta, nunca fixa
no código: se uma comissão entrar ou sair do índice, isso aparece como
mudança registrada.

### Limites da fonte

- A página oficial pode estar desatualizada (já foram vistas páginas com
  data de atualização antiga e partido trocado). O site exibe
  "fonte: ALECE, conferido em <data/hora>" e não promete o que a fonte
  não garante.
- Afastamentos e substituições só aparecem aqui depois que a própria
  Assembleia atualiza a página. O ato formal de designação sai no
  DOALECE (Diário Oficial da ALECE), que serve de conferência cruzada.
- Comissões temporárias e CPIs ainda não entram: não há página índice
  equivalente com composição estável.

## Como funciona

- `coletor.py` — lê a fonte oficial (só biblioteca padrão do Python),
  normaliza e grava `data/dados.json`. Se o layout mudar ou vier dado de
  menos, ele **falha alto e não sobrescreve** o dado anterior: nunca
  publica vazio.
- `index.html` + `style.css` + `app.js` — site estático, sem framework,
  mobile primeiro, com busca por comissão, deputado ou partido.
- `data/mudancas.md` — registro legível de cada divergência detectada
  ("saiu X, entrou Y na comissão Z"). Nada é sobrescrito em silêncio:
  a comparação é por hash do conteúdo normalizado, sem o carimbo de data.

## Como atualizar

Manual:

```bash
python3 coletor.py           # coleta, registra mudança e grava
python3 coletor.py --check   # só confere; código de saída 2 se houver divergência
```

Automático: o workflow `.github/workflows/atualizar.yml` roda o coletor
todo dia e faz commit de `data/` apenas quando algo mudou (o diff legível
vai junto em `data/mudancas.md`). Para ele funcionar, o repositório
precisa estar com o GitHub Actions habilitado e permissão de escrita de
conteúdo para o `GITHUB_TOKEN` (Settings → Actions → General →
Workflow permissions → Read and write permissions).

Para publicar o site, basta servir a raiz do repositório como site
estático (por exemplo, GitHub Pages apontando para a branch `main`).

## Roteiro

Piloto na ALECE. Depois, o mesmo desenho para a Câmara Municipal de
Fortaleza: comissões e vereadores em exercício, sempre da fonte oficial.
