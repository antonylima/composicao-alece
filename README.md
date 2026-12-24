# Composição da ALECE

Site simples, de utilidade pública, para a população acompanhar em cards:

- a composição das **comissões técnicas permanentes** da Assembleia
  Legislativa do Ceará (presidente, vice, titulares e suplentes, partido, secretário(a),
  e-mail, telefone e dia/hora da reunião ordinária);
- a **lista de deputados em exercício**, incluindo suplentes em exercício
  e titulares licenciados, marcados como tais;
- a **Mesa Diretora**, os **presidentes das comissões técnicas
  permanentes**, os **órgãos da
  Casa** (Corregedoria, Ouvidoria, Conselho de Ética, Prerrogativas) e as
  **bancadas por partido** e a **estrutura administrativa** (quem dirige
  cada departamento, diretoria, secretaria e coordenadoria, com e-mail
  institucional) — quem é quem na Assembleia num lugar só, útil pra
  população e pros próprios funcionários;
- e, cruzando as listas, a **situação real de cada cadeira**: titular
  licenciado com o **suplente assumindo**, e quem está na comissão como
  suplente em exercício na Assembleia.
  O site da ALECE espalha cada comissão numa página; aqui é uma tela só,
  com busca, filtro por situação e clique no deputado para ver em quais
  comissões técnicas permanentes ele está e em que condição.

Projeto independente. Não é site oficial da Assembleia.

## Fonte

Tudo vem da fonte oficial, [al.ce.gov.br](https://www.al.ce.gov.br):

- índice das comissões técnicas permanentes: `https://www.al.ce.gov.br/paginas/comissoes?menu=142`
- cada comissão técnica permanente: `https://www.al.ce.gov.br/comissoes-permanentes/<slug>`
  e a composição em `.../<slug>/composicao`
- deputados: `https://www.al.ce.gov.br/deputados`
- Mesa Diretora e órgãos: a ALECE não publica página de composição viva
  desses grupos; os cargos vêm das notícias oficiais de posse/anúncio
  (URL registrada em cada grupo no JSON) e são cruzados a cada coleta
  com foto, partido e situação atuais da lista de deputados. Se um nome
  sair da lista, a coleta falha alto. Lideranças de bancada não entram:
  a fonte oficial só traz a indicação do início do biênio, já vencida.

- estrutura administrativa: página oficial
  `https://www.al.ce.gov.br/paginas/59-estrutura-istrativa` (gestores
  nomeados, cargo e e-mail) e páginas oficiais da Central de
  Contratações, do Departamento de Plenário e da Unipace; a hierarquia
  segue a resolução de estrutura organizacional. Unidade cujo gestor
  as páginas coletadas não nomeiam aparece sem nome — nunca inventado.

A lista de comissões técnicas permanentes é **descoberta** no índice a cada coleta, nunca fixa
no código: se uma comissão técnica permanente entrar ou sair do índice, isso aparece como
mudança registrada.

### Limites da fonte

- A página oficial pode estar desatualizada (já foram vistas páginas com
  data de atualização antiga e partido trocado). O site exibe
  "fonte: ALECE, conferido em <data/hora>" e não promete o que a fonte
  não garante.
- Afastamentos e substituições só aparecem aqui depois que a própria
  Assembleia atualiza a página. O ato formal de designação sai no
  DOALECE (Diário Oficial da ALECE), que serve de conferência cruzada.
- A fonte **não diz quem cada suplente em exercício substitui** na
  Assembleia (nem na lista de deputados, nem na página individual).
  Nenhum vínculo desse tipo é afirmado aqui: o selo "suplente assumindo" diz só
  o que a fonte sustenta.
- "Titular licenciado, suplente assumindo" é leitura do
  pareamento oficial titular/suplente da composição cruzado com a
  situação na lista de deputados.
- Comissões temporárias e CPIs ainda não entram: não há página índice
  equivalente com composição estável.

## Como funciona

- `coletor.py` — lê a fonte oficial (só biblioteca padrão do Python),
  cruza deputados × comissões técnicas permanentes (situação real de cada cadeira, alertas e
  resumo em `resumo`/`limites` do JSON), normaliza e grava
  `data/dados.json`. Se o layout mudar ou vier dado de
  menos, ele **falha alto e não sobrescreve** o dado anterior: nunca
  publica vazio.
- `index.html` + `style.css` + `app.js` — site estático, sem framework,
  mobile primeiro: busca, atalhos para Mesa/presidentes/órgãos/licenciados/suplentes assumindo/bancadas/estrutura administrativa, card de comissão técnica permanente com
  alertas e composição real expansível, clique no deputado abre as
  comissões técnicas permanentes dele com a condição em cada uma.
- `data/mudancas.md` — registro legível de cada divergência detectada
  ("saiu X, entrou Y na comissão técnica permanente Z"). Nada é sobrescrito em silêncio:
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
Fortaleza: comissões técnicas permanentes e vereadores em exercício, sempre da fonte oficial.
