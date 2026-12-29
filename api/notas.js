'use strict';

const { samePassword } = require('../lib/auth');
const { FeedErro } = require('../lib/feed');
const { criarServicoNotas, SENHA_ADMIN } = require('../lib/notas');

let servico = null;

/** Monta o serviço a partir das variáveis de ambiente do R2 (as mesmas do Feed). */
function obterServico() {
  if (servico) return servico;
  const e = process.env;
  const r2 = { accountId: e.R2_ACCOUNT_ID, bucket: e.R2_BUCKET || 'reveillon', accessKeyId: e.R2_ACCESS_KEY_ID, secretAccessKey: e.R2_SECRET_ACCESS_KEY };
  const faltando = [];
  if (!r2.accountId) faltando.push('R2_ACCOUNT_ID');
  if (!r2.accessKeyId) faltando.push('R2_ACCESS_KEY_ID');
  if (!r2.secretAccessKey) faltando.push('R2_SECRET_ACCESS_KEY');
  if (!e.R2_PUBLIC_URL) faltando.push('R2_PUBLIC_URL');
  if (faltando.length) throw new FeedErro(503, 'notas_nao_configuradas', `Notas fiscais ainda não configuradas (faltam: ${faltando.join(', ')}).`);
  const { criarArmazenamentoR2 } = require('../lib/r2');
  servico = criarServicoNotas({ armazenamento: criarArmazenamentoR2(r2), publicUrl: e.R2_PUBLIC_URL });
  return servico;
}

async function lerJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let texto = '';
  if (typeof req.body === 'string') texto = req.body;
  else if (Buffer.isBuffer(req.body)) texto = req.body.toString('utf8');
  else for await (const parte of req) texto += parte;
  try { return JSON.parse(texto || '{}'); } catch (_) { throw new FeedErro(400, 'json_invalido', 'Pedido inválido.'); }
}

/** `fabrica` existe para os testes e o modo de demonstração trocarem o serviço. */
function criarHandler(fabrica = obterServico) {
  return async function handler(req, res) {
    const senha = process.env.DASHBOARD_PASSWORD;
    res.setHeader('Cache-Control', 'no-store');

    if (senha && !samePassword(req.headers['x-senha'], senha)) return res.status(401).json({ erro: 'senha_necessaria' });

    try {
      if (req.method === 'GET') return res.status(200).json(await fabrica().listar());

      if (req.method === 'POST' || req.method === 'DELETE') {
        // 403 (e não 401): 401 faz a tela voltar para o login do dashboard.
        if (!samePassword(req.headers['x-admin'], SENHA_ADMIN)) {
          return res.status(403).json({ erro: 'senha_admin_invalida', detalhe: 'Senha de administração incorreta.' });
        }
        if (req.method === 'POST') {
          const corpo = await lerJson(req);
          return res.status(201).json(await fabrica().salvar(corpo.id, corpo.imagem));
        }
        const query = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
        return res.status(200).json(await fabrica().remover(query.id));
      }
      res.setHeader('Allow', 'GET, POST, DELETE');
      return res.status(405).json({ erro: 'metodo_nao_permitido' });
    } catch (err) {
      if (err instanceof FeedErro) return res.status(err.status).json({ erro: err.codigo, detalhe: err.message });
      console.error('notas:', err && err.message);
      return res.status(502).json({ erro: 'notas_indisponiveis', detalhe: 'Não foi possível acessar as notas fiscais agora.' });
    }
  };
}

module.exports = criarHandler();
module.exports.criarHandler = criarHandler;
