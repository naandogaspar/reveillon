# CLAUDE.md

Este arquivo orienta o Claude Code (claude.ai/code) ao trabalhar com o código deste repositório.

## O que é

Um dashboard somente leitura ("Dashboard do Réveillon") publicado na Vercel. **A planilha do Google é a única fonte de dados**, e nada é gravado de volta. Node.js ≥ 20, CommonJS, **nenhuma dependência npm** e nenhuma etapa de build. Código, comentários, textos da interface e nomes dos testes estão em português: mantenha essa convenção.

## Comandos

```
npm test                                   # node --test test/sheet.test.js
node --test --test-name-pattern="cerveja" test/sheet.test.js   # roda só os testes cujo nome combina
npm run dev                                # http://localhost:3000, lê a planilha de verdade
```

`npm run dev:mock` e `PASSWORD=abc npm run dev` usam a sintaxe Unix para variáveis de ambiente e falham no Windows, onde o npm usa o cmd.exe por padrão. No PowerShell, use `$env:MOCK=1; node scripts/dev.js` (dados de demonstração, sem internet) ou `$env:PASSWORD="abc"; node scripts/dev.js` (tela de senha). No modo mock, `MOCK_NOW=<data ISO>` fixa o "agora", o que ajuda a testar a contagem regressiva.

O projeto não tem linter nem formatador configurado.

Publicação: cada push para o GitHub publica sozinho na Vercel (`main` vai para produção, as outras branches geram endereços de preview).

## Arquitetura

Os dados vão da planilha do Google para `lib/sheet.js`, de lá para `api/dados.js` e por fim para `public/app.js`.

- **`lib/sheet.js`**: toda a leitura e a regra de negócio, em funções puras (cobertas por testes). `loadDashboard` baixa três abas (PAGANTES, SAIDAS e CERVEJA) em paralelo pelo endpoint de exportação em CSV (`/export?format=csv&gid=…`). O endpoint `gviz` é evitado de propósito, porque ele apaga textos que não combinam com o tipo que deduz para a coluna. `buildDashboard(rows, { tripYear, now })` monta o JSON que o frontend consome. A aba CERVEJA é opcional: se falhar, fica `cerveja: null` e um aviso entra em `avisos`.
- **`api/dados.js`**: função serverless da Vercel. Guarda a leitura em memória (`MEMO_MS` = 15 s por instância) e confere a senha opcional, enviada no cabeçalho `x-senha`, contra `DASHBOARD_PASSWORD` (comparação dos hashes com timingSafeEqual). Sem senha, responde com `public, s-maxage=15, stale-while-revalidate=30`. Com senha, responde com `private`, porque dados protegidos nunca podem ficar no cache da CDN. Em caso de erro, devolve 502 `planilha_indisponivel`.
- **`public/`**: frontend estático em JavaScript puro (`app.js`). Busca `/api/dados` e desenha as abas Início, Casa, Comida, Cerveja e Gastos. Atualiza a cada 60 s e quando a aba do navegador volta a ficar visível. A senha fica guardada no `localStorage` (`reveillon-senha`). Os ícones são SVGs do Font Awesome embutidos em `icons.js`.
- **`scripts/dev.js`**: servidor local com `node:http` que imita a Vercel. Serve a pasta `public/` e encaminha `/api/dados` para a função de verdade (acrescentando `res.status` e `res.json`, que o Node puro não tem). Com `MOCK`, monta a resposta a partir de `test/fixtures.js`. Se mudar os campos que envolvem a resposta em `api/dados.js` (`titulo`, `local`, `protegido`), repita a mudança em `mockApi`.
- **`test/fixtures.js`**: matrizes de linhas, no formato do CSV, copiadas da planilha real. São usadas pelos testes e pelo servidor mock.

## Regras de leitura da planilha (implementadas em `lib/sheet.js` e cobertas por testes)

- As colunas são encontradas **pelo cabeçalho, com expressão regular** (`findCol`), nunca por posição fixa, para que dê para inserir linhas e colunas. Preserve isso ao mexer nas funções de leitura.
- PAGANTES: os títulos de grupo (`ADULTOS`, `CRIANÇAS 1`...) ficam em linhas próprias. As colunas do cabeçalho são `VALOR CASA`, `PAGO CASA`, `VALOR COMIDA` e `PAGO COMIDA`. O valor pendente é **recalculado** como valor − pago, nunca lido da planilha, e nunca fica negativo. Se a coluna PENDENTE da planilha divergir do cálculo, um aviso entra em `avisos`. Linhas `Total`, linhas `Endereço:` e linhas sem nome são ignoradas. `--` significa "não se aplica" (vira `null`).
- SAIDAS: `DATA` (dd/mm, com o ano deduzido de `TRIP_YEAR`, de modo que datas de janeiro caem no ano seguinte), `SAIDA`, `VALOR` e `OBS`. Todos os gastos saem do dinheiro da comida. O saldo da comida (arrecadado − gasto) pode ficar negativo. Uma coluna `TIPO` antiga é ignorada.
- CERVEJA: `QTD.` aparece como `LATAS`, e a grafia errada `LITOS` também é aceita. Linhas sem nome são descartadas. O rodapé soma as colunas numéricas, menos `ML.`.
- Valores em dinheiro são lidos no formato brasileiro (`R$ 1.234,56`). Nomes e textos aparecem exatamente como estão na planilha. A data de "hoje" é calculada no fuso `America/Sao_Paulo`.

## Valores fixos no código

- Endereço mostrado no Início: `ADDRESS` em `public/app.js`.
- Piadas de cerveja: `JOKES` em `public/app.js`.
- Datas da viagem para a contagem regressiva: `TRIP_START` e `TRIP_END` em `lib/sheet.js`.
- ID da planilha padrão e gids das abas: `DEFAULT_SHEET_ID` e `DEFAULT_GIDS` em `lib/sheet.js`.

Variáveis de ambiente opcionais (todas listadas no `README.md`): `DASHBOARD_PASSWORD`, `SHEET_ID`, `TRIP_YEAR`, `TRIP_TITLE`, `TRIP_LOCATION`, `GID_PAGANTES`, `GID_SAIDAS` e `GID_CERVEJA`.

A planilha precisa estar compartilhada como "Qualquer pessoa com o link (leitor)". Se não estiver, o Google devolve uma página HTML, e `fetchTab` lança um erro específico para esse caso.
