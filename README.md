# Dashboard do Réveillon

Página somente leitura para os participantes acompanharem pagamentos e gastos.
**A planilha do Google é o banco de dados**: você continua preenchendo nela e o dashboard
mostra o que estiver lá (atualização em cerca de 15 a 45 segundos, veja o fim deste arquivo).

Abas: **Início** (endereço com botões, contagem regressiva ao vivo e totais de cerveja com piada),
**Casa** e **Comida** (pagamentos por pessoa), **Cerveja** (tabela ordenável) e **Gastos**
(saídas e saldo da alimentação). Tema escuro (azul-marinho com detalhes dourados).

Fluxo de trabalho: cada push para o GitHub publica sozinho na Vercel (`main` vai para produção;
as outras branches geram um endereço de preview).

## Publicar no Vercel

1. Suba esta pasta para um repositório no GitHub.
2. No Vercel: **Add New → Project**, escolha o repositório e clique em **Deploy**
   (não precisa de build; a pasta `public/` vira o site e `api/dados.js` vira a função).
3. Pronto. Sem GitHub, também funciona: `npx vercel` dentro desta pasta.

### Variáveis de ambiente (Settings → Environment Variables), todas opcionais

| Nome | Para que serve | Padrão |
|---|---|---|
| `DASHBOARD_PASSWORD` | Liga uma senha única para o grupo. Sem ela, o site mostra a tela "Entrar" e não entrega nenhum dado. O navegador guarda a senha depois do primeiro acesso. | sem senha |
| `SHEET_ID` | ID da planilha (trecho entre `/d/` e `/edit` na URL). | planilha "Reveillon 2027" |
| `TRIP_YEAR` | Ano de início da viagem; datas sem ano (30/12, 01/01) usam isto. | `2026` |
| `TRIP_TITLE` | Título no topo (por padrão vem do código). | `Réveillon 2027` |
| `TRIP_LOCATION` | Local mostrado ao lado das datas (ex.: `Maricá, RJ`). | vazio |
| `GID_PAGANTES`, `GID_SAIDAS`, `GID_CERVEJA` | Número `gid=` de cada aba (aparece na URL ao abrir a aba). Só mude se usar outra planilha. | abas da planilha padrão |

Depois de mudar uma variável, faça um novo deploy.

## Regras da planilha

- O **endereço** do Início (com os botões Copiar e Abrir no mapa) é fixo no código: `ADDRESS` em `public/app.js`.
- As **datas da viagem** (contagem regressiva do Início) são fixas no código: `TRIP_START` e `TRIP_END` em `lib/sheet.js`.
- A planilha precisa estar compartilhada como **"Qualquer pessoa com o link" (leitor)**.
  Se você restringir o acesso, o dashboard para de funcionar.
- **PAGANTES**: títulos de grupo em linhas próprias (`ADULTOS`, `CRIANÇAS 1`...) e colunas
  achadas pelo cabeçalho (`VALOR CASA`, `PAGO CASA`, `VALOR COMIDA`, `PAGO COMIDA`).
  Dá para inserir linhas e colunas. Os saldos "pendente" são recalculados (valor − pago);
  se a planilha divergir do cálculo, o aviso aparece em `/api/dados` no campo `avisos`.
  Linhas `Total`, `Endereço:` e linhas sem nome são ignoradas. `--` significa "não se aplica".
- **SAIDAS**: `DATA` (dd/mm), `SAIDA` (rótulo), `VALOR` e `OBS` (descrição completa). Todas as saídas
  são da comida: a aba **Gastos** mostra a lista e o saldo (*arrecadado da comida − gastos*), que pode
  ficar negativo. Uma coluna `TIPO` antiga, se existir, é ignorada.
- **CERVEJA**: cópia da aba no site, ordenável por qualquer coluna (começa por nome).
  A primeira linha é o cabeçalho (`ADULTOS`, `ENGR.`, `QTD.`, `ML.`, `LITROS`); `QTD.` aparece como `LATAS`
  e a grafia `LITOS` também é aceita. Linhas sem nome são descartadas. O rodapé soma as colunas numéricas
  (menos `ML.`). O card da Início mostra o total de `LITROS` e de `LATAS` e uma piada de cerveja, escolhida
  a cada carregamento (lista `JOKES` em `public/app.js`). Se a aba falhar, o resto do painel continua funcionando.
- Nomes e textos aparecem exatamente como estão na planilha.

## Instalar no celular

O dashboard pode ser adicionado à tela inicial e abre como um app, em tela cheia:

- **Android (Chrome):** menu ⋮ → **Instalar app** (ou **Adicionar à tela inicial**).
- **iPhone (Safari):** botão Compartilhar → **Adicionar à Tela de Início**.

Os dados continuam vindo da internet a cada abertura, então o app instalado não funciona sem internet.
Os ícones ficam em `public/icons/`. Para mudar o desenho, edite `scripts/gerar-icones.js` e rode
`node scripts/gerar-icones.js`. O nome do app instalado vem de `public/manifest.webmanifest`.

## Rodar no computador

```
npm test            # testes do leitor da planilha
npm run dev         # http://localhost:3000, lê a planilha de verdade
npm run dev:mock    # usa uma cópia dos dados (sem internet)
PASSWORD=abc npm run dev   # testa a senha
```

## Limites

- Somente leitura: ninguém altera dados pelo dashboard.
- Sem histórico: a planilha guarda só o total pago por pessoa, então não há gráfico por data.
- A senha protege os **dados**; a página em si é pública, e a planilha continua acessível a quem tiver o link dela.
- A senha é uma só para todo o grupo (não há conta por pessoa). Para trocar, mude `DASHBOARD_PASSWORD` e faça um novo deploy.

## Créditos

Ícones: [Font Awesome Free](https://fontawesome.com), licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Estão embutidos em `public/icons.js`.

## Tempo de atualização

Depois que você edita a planilha, a mudança aparece em cerca de 15 a 45 segundos:
o servidor guarda a leitura por 15 s (`MEMO_MS` em `api/dados.js`), o cache do Vercel vale 15 s
(mais 30 s de tolerância) e a página aberta se atualiza a cada 60 s e ao voltar para a aba.
