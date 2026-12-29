'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarServicoNotas, SENHA_ADMIN } = require('../lib/notas');
const { criarHandler } = require('../api/notas');
const { armazenamentoMemoria, jpegFalso } = require('./fakes');
const { parseSaidas } = require('../lib/sheet');

const b64 = (b) => b.toString('base64');
const conversor = async (buffer) => ({ buffer: Buffer.concat([Buffer.from('WEBP:'), buffer]) });

function montar() {
  const armazenamento = armazenamentoMemoria();
  const servico = criarServicoNotas({ armazenamento, publicUrl: 'https://cdn.exemplo.com/', converter: conversor, agora: () => 1234 });
  return { armazenamento, servico };
}

function resposta() {
  const r = { headers: {}, codigo: 200, corpo: null };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.codigo = c; return r; };
  r.json = (o) => { r.corpo = o; return r; };
  return r;
}

test('notas: salvar grava notas/<id>.webp e devolve o link com versão', async () => {
  const { armazenamento, servico } = montar();
  const r = await servico.salvar('7', b64(jpegFalso()));
  assert.equal(r.url, 'https://cdn.exemplo.com/notas/7.webp?v=1234');
  const obj = armazenamento.objetos.get('notas/7.webp');
  assert.equal(obj.tipo, 'image/webp');
  assert.ok(obj.corpo.toString().startsWith('WEBP:'));
});

test('notas: id com zeros à esquerda aponta para o mesmo arquivo', async () => {
  const { armazenamento, servico } = montar();
  await servico.salvar('007', b64(jpegFalso()));
  assert.ok(armazenamento.objetos.has('notas/7.webp'));
});

test('notas: listar devolve só notas/<n>.webp, por id', async () => {
  const { armazenamento, servico } = montar();
  await servico.salvar('2', b64(jpegFalso()));
  await servico.salvar('10', b64(jpegFalso()));
  armazenamento.objetos.set('feed/x.webp', { corpo: Buffer.from('x'), tipo: 'image/webp' });
  armazenamento.objetos.set('notas/abc.webp', { corpo: Buffer.from('x'), tipo: 'image/webp' });
  const { notas } = await servico.listar();
  assert.deepEqual(Object.keys(notas).sort(), ['10', '2']);
  assert.match(notas['2'], /^https:\/\/cdn\.exemplo\.com\/notas\/2\.webp\?v=\d+$/);
});

test('notas: trocar a foto de um id sobrescreve o arquivo', async () => {
  const { armazenamento, servico } = montar();
  await servico.salvar('3', b64(Buffer.concat([jpegFalso(), Buffer.from('A')])));
  await servico.salvar('3', b64(Buffer.concat([jpegFalso(), Buffer.from('B')])));
  assert.equal([...armazenamento.objetos.keys()].filter((k) => k.startsWith('notas/')).length, 1);
  assert.ok(armazenamento.objetos.get('notas/3.webp').corpo.toString().endsWith('B'));
});

test('notas: remover apaga o arquivo e é idempotente', async () => {
  const { armazenamento, servico } = montar();
  await servico.salvar('4', b64(jpegFalso()));
  await servico.remover('4');
  assert.equal(armazenamento.objetos.has('notas/4.webp'), false);
  await servico.remover('4');
});

test('notas: rejeita id inválido, foto vazia, não imagem e foto grande', async () => {
  const { servico } = montar();
  for (const id of ['', 'abc', '../x', '1/2', '12345678', undefined]) {
    await assert.rejects(servico.salvar(id, b64(jpegFalso())), (e) => e.status === 422 && e.codigo === 'id_invalido');
  }
  await assert.rejects(servico.salvar('1', ''), (e) => e.codigo === 'foto_ausente');
  await assert.rejects(servico.salvar('1', b64(Buffer.from('isto não é uma imagem de verdade'))), (e) => e.status === 415);
  await assert.rejects(servico.salvar('1', b64(Buffer.concat([jpegFalso(), Buffer.alloc(3 * 1024 * 1024)]))), (e) => e.status === 413);
  await assert.rejects(servico.remover('x'), (e) => e.codigo === 'id_invalido');
});

test('notas: falha do R2 vira 502 armazenamento_falhou', async () => {
  const armazenamento = { async enviar() { throw new Error('R2 respondeu 403 AccessDenied'); }, async apagar() { throw new Error('R2 respondeu 403 AccessDenied'); }, async listar() { return []; } };
  const servico = criarServicoNotas({ armazenamento, publicUrl: 'x', converter: conversor });
  await assert.rejects(servico.salvar('1', b64(jpegFalso())), (e) => e.status === 502 && /AccessDenied/.test(e.message));
  await assert.rejects(servico.remover('1'), (e) => e.status === 502 && /AccessDenied/.test(e.message));
});

test('api/notas: enviar e remover exigem a senha de administração; listar não', async () => {
  const { servico } = montar();
  const h = criarHandler(() => servico);
  delete process.env.DASHBOARD_PASSWORD;

  let res = await h({ method: 'POST', headers: {}, body: { id: '1', imagem: b64(jpegFalso()) } }, resposta());
  assert.equal(res.codigo, 403);
  res = await h({ method: 'POST', headers: { 'x-admin': 'errada' }, body: { id: '1', imagem: b64(jpegFalso()) } }, resposta());
  assert.equal(res.codigo, 403);
  res = await h({ method: 'DELETE', headers: {}, query: { id: '1' } }, resposta());
  assert.equal(res.codigo, 403);

  res = await h({ method: 'POST', headers: { 'x-admin': SENHA_ADMIN }, body: { id: '1', imagem: b64(jpegFalso()) } }, resposta());
  assert.equal(res.codigo, 201);
  res = await h({ method: 'GET', headers: {} }, resposta());
  assert.deepEqual(Object.keys(res.corpo.notas), ['1']);
  res = await h({ method: 'DELETE', headers: { 'x-admin': SENHA_ADMIN }, query: { id: '1' } }, resposta());
  assert.equal(res.codigo, 200);
  res = await h({ method: 'GET', headers: {} }, resposta());
  assert.deepEqual(res.corpo.notas, {});
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('api/notas: com senha do dashboard, sem ela responde 401 (inclusive para listar)', async () => {
  const { servico } = montar();
  const h = criarHandler(() => servico);
  process.env.DASHBOARD_PASSWORD = 'festa';
  try {
    let res = await h({ method: 'GET', headers: {} }, resposta());
    assert.equal(res.codigo, 401);
    res = await h({ method: 'GET', headers: { 'x-senha': 'festa' } }, resposta());
    assert.equal(res.codigo, 200);
    res = await h({ method: 'POST', headers: { 'x-senha': 'festa' }, body: { id: '1', imagem: b64(jpegFalso()) } }, resposta());
    assert.equal(res.codigo, 403);
  } finally { delete process.env.DASHBOARD_PASSWORD; }
});

test('api/notas: sem variáveis do R2 responde 503 listando o que falta', async () => {
  const h = criarHandler();
  delete process.env.R2_ACCOUNT_ID; delete process.env.DASHBOARD_PASSWORD;
  const res = await h({ method: 'GET', headers: {} }, resposta());
  assert.equal(res.codigo, 503);
  assert.match(res.corpo.detalhe, /R2_ACCOUNT_ID/);
});

test('planilha: a coluna ID vira notaId e ID repetido gera aviso', () => {
  const linhas = [
    ['ID', 'DATA', 'SAIDA', 'VALOR', 'OBS'],
    ['1', '30/12', 'Carne', 'R$ 100,00', ''],
    ['2', '30/12', 'Gelo', 'R$ 20,00', ''],
    ['2', '31/12', 'Pão', 'R$ 10,00', ''],
    ['', '31/12', 'Sem id', 'R$ 5,00', ''],
  ];
  const g = parseSaidas(linhas, { tripYear: 2026 });
  assert.deepEqual(g.itens.map((i) => i.notaId).sort(), ['', '1', '2', '2']);
  assert.ok(g.avisos.some((a) => /ID 2 repetido/.test(a)));
});

test('planilha: sem coluna ID, notaId fica vazio e nada quebra', () => {
  const g = parseSaidas([['DATA', 'SAIDA', 'VALOR', 'OBS'], ['30/12', 'Carne', 'R$ 100,00', '']], { tripYear: 2026 });
  assert.equal(g.itens[0].notaId, '');
  assert.equal(g.avisos.length, 0);
});

test('r2: listar lê o XML (com paginação e &amp;) e apagar usa DELETE assinado', async () => {
  const { criarArmazenamentoR2 } = require('../lib/r2');
  const chamadas = [];
  const original = global.fetch;
  const pagina1 = '<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok/1+2</NextContinuationToken>'
    + '<Contents><Key>notas/1.webp</Key><LastModified>2026-12-29T10:00:00.000Z</LastModified></Contents></ListBucketResult>';
  const pagina2 = '<ListBucketResult><IsTruncated>false</IsTruncated>'
    + '<Contents><Key>notas/a&amp;b.webp</Key><LastModified>2026-12-29T11:00:00.000Z</LastModified></Contents></ListBucketResult>';
  global.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: opts.method, auth: opts.headers.authorization });
    if (opts.method === 'DELETE') return { ok: true, status: 204, text: async () => '' };
    return { ok: true, status: 200, text: async () => (chamadas.length === 1 ? pagina1 : pagina2) };
  };
  try {
    const r2 = criarArmazenamentoR2({ accountId: 'conta', bucket: 'reveillon', accessKeyId: 'AK', secretAccessKey: 'SK', agora: () => new Date('2026-12-29T12:00:00Z') });
    const lista = await r2.listar('notas/');
    assert.deepEqual(lista.map((o) => o.chave), ['notas/1.webp', 'notas/a&b.webp']);
    assert.match(chamadas[0].url, /^https:\/\/conta\.r2\.cloudflarestorage\.com\/reveillon\?list-type=2&prefix=notas%2F$/);
    assert.match(chamadas[1].url, /continuation-token=tok%2F1%2B2/);
    assert.match(chamadas[0].auth, /^AWS4-HMAC-SHA256 Credential=AK\/20261229\/auto\/s3\/aws4_request/);
    await r2.apagar('notas/1.webp');
    assert.equal(chamadas[2].method, 'DELETE');
    assert.equal(chamadas[2].url, 'https://conta.r2.cloudflarestorage.com/reveillon/notas/1.webp');
  } finally { global.fetch = original; }
});
