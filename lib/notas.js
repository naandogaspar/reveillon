'use strict';

/**
 * Foto da nota fiscal de cada gasto, ligada pelo ID da linha na planilha (coluna ID).
 * O arquivo é `notas/<ID>.webp` no mesmo bucket do Feed: sem banco de dados.
 *  - enviar de novo para o mesmo ID troca a foto;
 *  - remover apaga o arquivo.
 */

const { FeedErro, formatoReconhecido, MAX_FOTO_BYTES } = require('./feed');

// Senha de quem pode anexar, trocar e remover notas. Fica só no servidor (nunca em public/).
const SENHA_ADMIN = 'canaadm';

const PREFIXO = 'notas/';
const ID_VALIDO = /^\d{1,6}$/;
const chaveDoId = (id) => `${PREFIXO}${id}.webp`;

function validarId(id) {
  const t = String(id ?? '').trim();
  if (!ID_VALIDO.test(t)) throw new FeedErro(422, 'id_invalido', 'O gasto precisa ter um ID numérico na planilha.');
  return String(Number(t)); // "007" e "7" apontam para o mesmo arquivo
}

/** `converter` recebe (buffer) e devolve { buffer }. */
function criarServicoNotas({ armazenamento, publicUrl, converter, agora = () => Date.now() }) {
  const base = String(publicUrl || '').replace(/\/+$/, '');
  const url = (id, versao) => `${base}/${chaveDoId(id)}?v=${versao}`;
  const converte = converter || ((b) => require('./imagem').converterParaWebp(b, { lado: 2000, qualidade: 80 }));

  return {
    /** { notas: { "3": "https://…/notas/3.webp?v=…" } } */
    async listar() {
      const notas = {};
      for (const o of await armazenamento.listar(PREFIXO)) {
        const m = o.chave.match(/^notas\/(\d{1,6})\.webp$/);
        if (m) notas[String(Number(m[1]))] = url(m[1], Date.parse(o.modificado) || 0);
      }
      return { notas };
    },

    async salvar(idBruto, imagemBase64) {
      const id = validarId(idBruto);
      const b64 = String(imagemBase64 || '').replace(/^data:[^,]*,/, '');
      const imagem = Buffer.from(b64, 'base64');
      if (!imagem.length) throw new FeedErro(422, 'foto_ausente', 'Escolha a foto da nota fiscal.');
      if (imagem.length > MAX_FOTO_BYTES) throw new FeedErro(413, 'foto_grande', 'A foto ficou grande demais. Tente outra.');
      if (!formatoReconhecido(imagem)) throw new FeedErro(415, 'foto_invalida', 'Envie uma foto em JPEG, PNG ou WebP.');
      let convertida;
      try { convertida = await converte(imagem); } catch (_) { throw new FeedErro(415, 'foto_invalida', 'Não foi possível ler essa foto. Tente outra.'); }
      try {
        await armazenamento.enviar(chaveDoId(id), convertida.buffer, 'image/webp');
      } catch (e) {
        throw new FeedErro(502, 'armazenamento_falhou', `Não foi possível guardar a nota agora (${e.message}).`);
      }
      return { id, url: url(id, agora()) };
    },

    async remover(idBruto) {
      const id = validarId(idBruto);
      try {
        await armazenamento.apagar(chaveDoId(id));
      } catch (e) {
        throw new FeedErro(502, 'armazenamento_falhou', `Não foi possível remover a nota (${e.message}).`);
      }
      return { id };
    },
  };
}

module.exports = { criarServicoNotas, SENHA_ADMIN, chaveDoId, validarId };
