'use strict';

/**
 * Envio de arquivos para o Cloudflare R2 pela API S3, com assinatura AWS SigV4
 * feita à mão (sem dependências). Usamos PUT, GET (listar) e DELETE de objetos.
 */

const crypto = require('node:crypto');

const sha256 = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (key, d) => crypto.createHmac('sha256', key).update(d).digest();
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Gera os cabeçalhos assinados (inclui Authorization) de uma requisição S3. */
function assinar({ method, host, path, query = {}, headers = {}, payloadHash, region, service = 's3', accessKeyId, secretAccessKey, amzDate }) {
  const dia = amzDate.slice(0, 8);
  const todos = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  Object.entries(headers).forEach(([k, v]) => { todos[k.toLowerCase()] = String(v).trim(); });

  const nomes = Object.keys(todos).sort();
  const canonicalHeaders = nomes.map((n) => `${n}:${todos[n]}\n`).join('');
  const signedHeaders = nomes.join(';');
  const canonicalQuery = Object.keys(query).sort().map((k) => `${encode(k)}=${encode(query[k])}`).join('&');
  const canonicalUri = path.split('/').map(encode).join('/');
  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');

  const escopo = `${dia}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, escopo, sha256(canonicalRequest)].join('\n');
  const chave = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, dia), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', chave).update(stringToSign).digest('hex');

  return {
    signature,
    headers: { ...todos, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${escopo}, SignedHeaders=${signedHeaders}, Signature=${signature}` },
  };
}

const textoDoErro = async (res) => {
  // O R2 explica o motivo no corpo (ex.: SignatureDoesNotMatch, AccessDenied, NoSuchBucket).
  const codigo = ((await res.text().catch(() => '')).match(/<Code>([^<]+)<\/Code>/) || [])[1];
  return `R2 respondeu ${res.status}${codigo ? ` ${codigo}` : ''}`;
};

const desxml = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Armazenamento R2: enviar(chave, buffer, tipo), listar(prefixo) e apagar(chave). */
function criarArmazenamentoR2({ accountId, bucket, accessKeyId, secretAccessKey, agora = () => new Date() }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;

  async function pedir({ method, path, query = {}, corpo, headers = {} }) {
    const amzDate = agora().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const { headers: h } = assinar({
      method, host, path, query, payloadHash: sha256(corpo || ''), region: 'auto', accessKeyId, secretAccessKey, amzDate, headers,
    });
    delete h.host; // o fetch define o Host sozinho
    const qs = Object.keys(query).sort().map((k) => `${encode(k)}=${encode(query[k])}`).join('&');
    const url = `https://${host}${path.split('/').map(encode).join('/')}${qs ? `?${qs}` : ''}`;
    return fetch(url, { method, headers: h, body: corpo, signal: AbortSignal.timeout(15000) });
  }

  return {
    async enviar(chave, corpo, contentType) {
      const res = await pedir({
        method: 'PUT', path: `/${bucket}/${chave}`, corpo,
        headers: { 'content-type': contentType, 'cache-control': 'public, max-age=31536000, immutable' },
      });
      if (!res.ok) throw new Error(await textoDoErro(res));
      return chave;
    },

    /** Lista os objetos com o prefixo: [{ chave, modificado }]. */
    async listar(prefixo) {
      const saida = [];
      let token;
      do {
        const query = { 'list-type': '2', prefix: prefixo };
        if (token) query['continuation-token'] = token;
        const res = await pedir({ method: 'GET', path: `/${bucket}`, query });
        if (!res.ok) throw new Error(await textoDoErro(res));
        const xml = await res.text();
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const chave = (m[1].match(/<Key>([\s\S]*?)<\/Key>/) || [])[1];
          const modificado = (m[1].match(/<LastModified>([^<]+)<\/LastModified>/) || [])[1];
          if (chave) saida.push({ chave: desxml(chave), modificado });
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? desxml((xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/) || [])[1] || '') : '';
      } while (token);
      return saida;
    },

    async apagar(chave) {
      const res = await pedir({ method: 'DELETE', path: `/${bucket}/${chave}` });
      if (!res.ok && res.status !== 404) throw new Error(await textoDoErro(res));
    },
  };
}

module.exports = { assinar, criarArmazenamentoR2, sha256 };
