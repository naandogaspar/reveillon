(() => {
  'use strict';

  const main = document.getElementById('main');
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const money = (n) => brl.format(n || 0);
  const pct = (n) => `${Math.round(n || 0)}%`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Títulos em CAIXA ALTA na planilha (ADULTOS, CRIANÇAS 1, CASA) viram "Adultos", "Crianças 1", "Casa".
  const sentence = (s) => (s && s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);
  const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
  const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  // Ordem alfabética em português: ignora maiúsculas, acentos e pontuação (ex.: "(Cris )" fica no C).
  const byName = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true, ignorePunctuation: true });

  // Ícones: Font Awesome Free (CC BY 4.0), embutidos em icons.js.
  const ic = (name) => {
    const i = (window.ICONS || {})[name];
    return i ? `<svg class="i" viewBox="0 0 ${i[0]} ${i[1]}" aria-hidden="true" focusable="false"><path fill="currentColor" d="${i[2]}"/></svg>` : '';
  };
  window.ic = ic;
  document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = ic(el.dataset.icon); });

  // Endereço da chácara (fixo no código; para mudar, edite aqui).
  const ADDRESS = {
    nome: 'Chácara Nosso Refúgio',
    linha: 'Rua Das Amendoas, Qd12 - LT 275 - Rincão Mimoso, Maricá - RJ, 24938-340',
  };
  const ADDRESS_FULL = `${ADDRESS.nome}: ${ADDRESS.linha}`;
  const MAP_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ADDRESS.nome}, ${ADDRESS.linha}`)}`;

  const ROUTES = {
    inicio: { title: 'Início', render: renderHome },
    casa: { title: 'Casa', render: () => renderPeople('casa') },
    comida: { title: 'Comida', render: () => renderPeople('comida') },
    cerveja: { title: 'Cerveja', render: renderBeer },
    feed: { title: 'Feed', render: renderFeed },
    gastos: { title: 'Gastos', render: renderExpenses },
  };

  let data = null;
  const filter = { q: '', status: 'todos' };
  const beerSort = { col: 0, dir: 1 }; // começa por nome, A-Z

  // ------------------------------------------------------------------ peças
  const STATUS_ICON = { quitado: 'check', parcial: 'half', pendente: 'empty', negativo: 'alert' };
  const STATUS_LABEL = { quitado: 'Quitado', parcial: 'Parcial', pendente: 'Pendente', negativo: 'Saldo negativo' };

  const chip = (status) => `<span class="chip chip--${status}">${ic(STATUS_ICON[status])}${STATUS_LABEL[status] || ''}</span>`;

  function bar(usado, total, kind, texto) {
    const p = total > 0 ? Math.min(100, (usado / total) * 100) : (usado > 0 ? 100 : 0);
    const label = `${money(usado)} ${texto} de ${money(total)} (${pct(p)})`;
    return `<div class="bar bar--${kind}" role="img" aria-label="${esc(label)}" title="${esc(label)}"><span style="width:${p.toFixed(2)}%"></span></div>`;
  }

  const kpi = (icon, label, value, caption) => `<div class="panel kpi">
      <p class="kpi-label">${ic(icon)}<span>${label}</span></p>
      <p class="kpi-value num">${value}</p>
      <p class="kpi-cap">${caption}</p>
    </div>`;

  const panelHead = (icon, title, extra) => `<div class="panel-head"><span class="tile" aria-hidden="true">${ic(icon)}</span><h2 class="grow">${title}</h2>${extra || ''}</div>`;

  /** Uma barra com título, percentual e duas linhas de apoio. */
  function gauge({ nome, kind, usado, total, texto, rotulo, esquerda, direita }) {
    const p = total > 0 ? Math.min(100, (usado / total) * 100) : (usado > 0 ? 100 : 0);
    return `<div class="gauge" style="--series:var(--${kind})">
      <div class="gauge-top"><span class="gauge-name"><span class="swatch" aria-hidden="true"></span>${nome}</span><span class="gauge-pct num">${pct(p)}<small>${rotulo}</small></span></div>
      ${bar(usado, total, kind, texto)}
      <div class="gauge-bottom num"><span>${esquerda}</span><span class="strong">${direita}</span></div>
    </div>`;
  }

  function updatedAt() {
    const fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(data.atualizadoEm)).map((x) => [x.type, x.value]));
    return `${parts.day}/${parts.month} às ${parts.hour}:${parts.minute}`;
  }
  const footer = () => `<p class="foot">Dados da planilha, atualizados às ${updatedAt()}. Para corrigir algo, fale com quem organiza a viagem.</p>`;

  // -------------------------------------------------------------------- início
  const pad2 = (n) => String(n).padStart(2, '0');
  let tickTimer = null;
  const stopTick = () => { clearInterval(tickTimer); tickTimer = null; };

  // Instante da largada: meia-noite do primeiro dia, no horário de Brasília.
  const startMs = () => Date.parse(`${data.viagem.inicio}T00:00:00-03:00`);

  function countdownHtml() {
    const { inicio, fim } = data.viagem || {};
    if (!inicio) return '';
    const range = fim && fim !== inicio ? `De: ${ddmm(inicio)} - Até: ${ddmm(fim)}` : ddmm(inicio);
    const meta = `<div class="countdown-meta"><span>${ic('calendar')}${range}</span></div>`;
    const today = dayNumber(data.hoje);
    const start = dayNumber(inicio);
    const end = dayNumber(fim || inicio);
    if (today < start) {
      const cell = (k, label) => `<div class="cd-cell"><span class="cd-num num" data-cd="${k}">00</span><span class="cd-label">${label}</span></div>`;
      return `<section class="panel countdown countdown--live anim" aria-label="Contagem regressiva">
        <div class="cd-top">
          <p class="countdown-text">Contagem regressiva para a viagem:</p>${meta}
        </div>
        <div class="cd-grid" role="timer" aria-label="Tempo até a viagem">${cell('d', 'dias')}${cell('h', 'horas')}${cell('m', 'min')}${cell('s', 'seg')}</div>
      </section>`;
    }
    let inner;
    if (today <= end) {
      const k = Math.round(today - start) + 1;
      const total = Math.round(end - start) + 1;
      inner = `<p class="countdown-num num">${k}</p><div><p class="countdown-text">º dia de ${total} da viagem</p>${meta}</div>`;
    } else {
      inner = `<div><p class="countdown-text">A viagem terminou</p>${meta}</div>`;
    }
    return `<section class="panel countdown anim" aria-label="Contagem regressiva">${inner}</section>`;
  }

  function tickCountdown() {
    const cells = main.querySelectorAll('[data-cd]');
    if (!cells.length) return;
    const left = Math.max(0, Math.floor((startMs() - Date.now()) / 1000));
    const v = { d: Math.floor(left / 86400), h: Math.floor(left / 3600) % 24, m: Math.floor(left / 60) % 60, s: left % 60 };
    cells.forEach((el) => { el.textContent = el.dataset.cd === 'd' ? String(v.d) : pad2(v[el.dataset.cd]); });
  }

  // Piadas de cerveja: uma por carregamento da página, sem repetir a anterior.
  const JOKES = [
    'Cerveja não resolve todos os problemas, mas a água também não.',
    'Moderação é importante: nunca beba mais do que a geladeira aguenta.',
    'Quem disse que dinheiro não traz felicidade nunca comprou um engradado.',
    'A cerveja quente é como segunda-feira: ninguém pediu.',
    'Não é bebedeira, é hidratação com opinião.',
    'Se a cerveja é líquida, então beber é só um pão fácil de engolir.',
    'O segredo do churrasco é simples: um olho na carne e o outro na cerveja.',
    'Cerveja gelada é o único relacionamento sério que dura até a última lata.',
    'Dieta de Réveillon: carboidrato líquido, que não conta.',
    'Quem conta as latas ainda não está no clima da festa.',
    'Prometo beber só uma. Só que eu não prometi qual tamanho.',
    'O melhor amigo do homem é o cachorro. O da virada é o isopor cheio.',
    'Cerveja é como fofoca: acaba rápido quando está boa.',
    'A diferença entre um engradado e um cofrinho é que o cofrinho a gente não esvazia no primeiro dia.',
    'Não estou dizendo que sou o dono da roda, mas o copo tá cheio e a conversa também.',
    'Espuma demais é sinal de pressa; espuma de menos, de quem abriu o canal errado.',
    'Quem inventou a cerveja merecia dois Nobéis: um de química e outro de paz.',
    'Se beber, dance. Se dançar, hidrate. Se hidratar, repita.',
    'Cuidado com o amigo que diz "só mais uma": ele está falando pelo grupo todo.',
    'Brindar com o copo vazio dá azar. Brindar com a lata vazia também.',
    'O isopor é a única caixa-forte em que todo mundo sabe a senha.',
    'Em 2027 eu prometo parar de prometer. Mas só depois da meia-noite.',
    'A única coisa que pode ficar mais gelada que a cerveja é a notícia de que acabou.',
    'Beba com moderação e peça ajuda para carregar o engradado.',
    'Cerveja boa é aquela que ninguém precisou buscar no mercado de madrugada.',
  ];
  const pickJoke = () => {
    let last = -1;
    try { last = Number(localStorage.getItem('piada')); } catch (_) { /* sem storage, segue */ }
    let i;
    do { i = Math.floor(Math.random() * JOKES.length); } while (i === last && JOKES.length > 1);
    try { localStorage.setItem('piada', String(i)); } catch (_) { /* ok */ }
    return JOKES[i];
  };
  const joke = pickJoke();

  // Card da Início: litros e latas de cerveja em destaque, mais uma piada.
  function beerCard() {
    const b = data.cerveja;
    if (!b || (b.litros == null && b.latas == null)) return '';
    const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
    const stat = (valor, label) => (valor == null ? '' : `<div class="beer-stat"><span class="beer-num num">${nf.format(valor)}</span><span class="beer-label">${label}</span></div>`);
    return `<section class="panel beer-card anim" aria-label="Total de cerveja">
      <div class="cd-top">
        <p class="countdown-text">Info Álcool:</p>
      </div>
    <div class="beer-stats">${stat(b.litros, 'litros de cerveja')}${stat(b.latas, 'latas')}</div>
      <p class="beer-joke">${ic('beer')}<span>${esc(joke)}</span></p>
    </section>`;
  }

  function renderHome() {
    return `
      <h1 class="sr-only">Início</h1>
      <section class="panel place" aria-labelledby="h-local">
        <div class="place-main">
          <span class="tile" aria-hidden="true">${ic('pin')}</span>
          <div>
            <h2 class="place-name" id="h-local">${esc(ADDRESS.nome)}</h2>
            <p class="place-addr">${esc(ADDRESS.linha)}</p>
          </div>
        </div>
        <div class="place-actions">
          <button type="button" class="btn btn--ghost" id="copy-addr">${ic('copy')}<span>Copiar endereço</span></button>
          <a class="btn" href="${MAP_URL}" target="_blank" rel="noopener noreferrer">${ic('map')}<span>Abrir no mapa</span></a>
        </div>
        <p class="sr-only" role="status" id="copy-status"></p>
      </section>
      ${countdownHtml()}
      ${beerCard()}`;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      // Alternativa para navegadores sem acesso à área de transferência.
      const t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_e) { ok = false; }
      t.remove();
      return ok;
    }
  }

  function bindHome() {
    tickCountdown();
    stopTick();
    tickTimer = setInterval(tickCountdown, 1000);
    const btn = document.getElementById('copy-addr');
    const status = document.getElementById('copy-status');
    if (!btn) return;
    let timer;
    btn.addEventListener('click', async () => {
      const ok = await copyText(ADDRESS_FULL);
      btn.innerHTML = `${ic(ok ? 'tick' : 'alert')}<span>${ok ? 'Endereço copiado' : 'Não foi possível copiar'}</span>`;
      status.textContent = ok ? 'Endereço copiado' : 'Não foi possível copiar o endereço';
      clearTimeout(timer);
      timer = setTimeout(() => { btn.innerHTML = `${ic('copy')}<span>Copiar endereço</span>`; status.textContent = ''; }, 2200);
    });
  }

  // ------------------------------------------------------- casa e comida
  function personRow(person, kind) {
    const part = person[kind];
    return `<li class="row">
      <div class="row-top"><span class="name">${esc(person.nome)}</span>${chip(part.status)}</div>
      ${bar(Math.min(part.pago, part.valor), part.valor, kind, 'pagos')}
      <div class="row-bottom num"><span>Pago ${money(Math.min(part.pago, part.valor))} de ${money(part.valor)}</span>${part.pendente > 0 ? `<span class="due">Falta ${money(part.pendente)}</span>` : (part.excedente > 0 ? `<span>Sobra ${money(part.excedente)}</span>` : '')}</div>
    </li>`;
  }

  function matches(person, kind) {
    const part = person[kind];
    if (!part) return false;
    if (filter.q && !person.nome.toLowerCase().includes(filter.q.toLowerCase())) return false;
    if (filter.status === 'aberto') return part.status !== 'quitado';
    if (filter.status === 'quitado') return part.status === 'quitado';
    return true;
  }

  function listHtml(kind) {
    const groups = data.pagamentos.grupos
      .map((g) => ({ g, pessoas: g.pessoas.filter((x) => matches(x, kind)).sort((a, b) => byName.compare(a.nome, b.nome)) }))
      .filter((x) => x.pessoas.length);
    if (!groups.length) {
      return `<p class="empty">${filter.q || filter.status !== 'todos' ? 'Ninguém corresponde a esse filtro.' : 'Nenhuma pessoa nesta lista ainda.'}</p>`;
    }
    return groups.map(({ g, pessoas }) => {
      const t = g[kind];
      return `<section class="group">
        <div class="group-head"><h2>${esc(sentence(g.titulo))}</h2><p class="sub num">${money(t.pago)} de ${money(t.valor)}</p></div>
        <ul class="cards">${pessoas.map((x) => personRow(x, kind)).join('')}</ul>
      </section>`;
    }).join('');
  }

  function renderPeople(kind) {
    const t = data.pagamentos[kind];
    const nome = kind === 'casa' ? 'casa' : 'comida';
    const seg = (id, label) => `<button type="button" data-f="${id}" aria-pressed="${filter.status === id}">${label}</button>`;
    return `
      <h1 class="page">${kind === 'casa' ? 'Pagamentos referente a Casa' : 'Pagamentos referente a Alimentação'}</h1>
      <div class="kpis anim">
        ${kpi('receipt', 'Previsto', money(t.valor), `${t.pessoas} pessoas`)}
        ${kpi('wallet', 'Pago', money(t.pago), `${pct(t.percentual)} do previsto`)}
        ${kpi('hourglass', 'Falta receber', money(t.pendente), 'ainda em aberto')}
        ${kpi('users', 'Pessoas quitadas', `${t.quitadas} de ${t.pessoas}`, `com a ${nome} paga`)}
      </div>
      <section class="panel anim" aria-label="Andamento do pagamento">
        ${gauge({ nome: sentence(nome.toUpperCase()), kind, usado: t.pago, total: t.valor, texto: 'pagos', rotulo: 'pago',
          esquerda: `Pago ${money(t.pago)} de ${money(t.valor)}`, direita: `Faltam ${money(t.pendente)}` })}
      </section>
      <div class="toolbar">
        <label class="field"><span class="sr-only">Buscar pessoa</span>${ic('search')}<input type="search" id="q" placeholder="Buscar pessoa" value="${esc(filter.q)}" autocomplete="off"></label>
        <div class="seg" role="group" aria-label="Filtrar por situação">${seg('todos', 'Todos')}${seg('aberto', 'Falta pagar')}${seg('quitado', 'Quitados')}</div>
      </div>
      <div id="lista" aria-live="polite">${listHtml(kind)}</div>
      ${footer()}`;
  }

  function bindPeople(kind) {
    const q = document.getElementById('q');
    const lista = document.getElementById('lista');
    if (!q || !lista) return;
    q.addEventListener('input', () => { filter.q = q.value.trim(); lista.innerHTML = listHtml(kind); });
    main.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
      filter.status = b.dataset.f;
      main.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      lista.innerHTML = listHtml(kind);
    }));
  }

  // -------------------------------------------------------------------- gastos
  // A aba controla só a comida: saldo (arrecadado - gastos) e as saídas dessa conta.
  function renderExpenses() {
    const g = data.gastos;
    const c = g.comida;
    const comida = data.pagamentos.comida;
    const n = g.itens.length;
    const resumo = c.negativo
      ? `Os gastos passaram do arrecadado em ${money(-c.saldo)}.`
      : `${pct(c.percentualUsado)} do arrecadado já foi usado.`;
    const lista = n
      ? `<ul class="ledger">${g.itens.map((i) => `<li class="row">
          <span class="name">${esc(i.descricao || 'Sem nome')}</span><span class="amount num">${money(i.valor)}</span>
          <div class="row-bottom"><span class="num">${esc(i.data || 'Sem data')}</span></div>
          ${i.obs ? `<p class="sub obs">${esc(i.obs)}</p>` : ''}
          ${notaHtml(i)}
        </li>`).join('')}</ul>`
      : '<p class="empty">Nenhuma saída de comida lançada ainda. Elas aparecem aqui quando forem adicionadas na aba SAIDAS da planilha.</p>';

    return `
      <h1 class="page">Saídas referente a Alimentação</h1>
      <div class="kpis anim">
        ${kpi('wallet', 'Arrecadado', money(c.recebido), `de ${money(comida.valor)} previstos`)}
        ${kpi('receipt', 'Gastos', money(c.gasto), `${n} ${n === 1 ? 'saída' : 'saídas'}`)}
        ${kpi('piggy', 'Saldo disponível', money(c.saldo), c.negativo ? 'gastos acima do arrecadado' : 'arrecadado menos gastos')}
        ${kpi('hourglass', 'Falta receber', money(comida.pendente), 'da comida, ainda em aberto')}
      </div>
      <section class="panel caixa anim" style="--series:var(--comida)" aria-label="Saldo da comida">
        ${panelHead('utensils', 'Saldo da comida', c.negativo ? chip('negativo') : '')}
        <p class="big num">${money(c.saldo)}<small>${c.negativo ? 'saldo negativo' : 'de saldo'}</small></p>
        ${bar(c.gasto, c.recebido, 'comida', 'gastos')}
        <div class="gauge-bottom num"><span>Arrecadado ${money(c.recebido)}</span><span class="strong">Gastos ${money(c.gasto)}</span></div>
        <p class="sub">${resumo}</p>
      </section>
      <section class="panel" aria-labelledby="h-lancamentos">
        ${panelHead('receipt', '<span id="h-lancamentos">Saídas da comida</span>')}
        <p class="panel-sub num">${money(g.total)} em ${n} ${n === 1 ? 'saída' : 'saídas'}</p>
        <p class="feed-status" id="nota-status" role="status" aria-live="polite"></p>
        ${lista}
      </section>
      ${footer()}`;
  }

  // -------------------------------------------------------------- notas fiscais
  // A foto de cada nota fica no bucket como notas/<ID>.webp, ligada ao ID da linha na planilha.
  // Todo mundo vê "Ver nota fiscal"; anexar, trocar e remover só aparecem em quem abre o site com ?adm.
  let notas = {};
  let notaOcupada = false;
  let notaTimer = null;
  const ADM = (() => {
    try {
      if (new URLSearchParams(location.search).has('adm')) sessionStorage.setItem('reveillon-adm', '1');
      return sessionStorage.getItem('reveillon-adm') === '1';
    } catch (_) { return new URLSearchParams(location.search).has('adm'); }
  })();
  let senhaAdm = '';
  const lerSenhaAdm = () => { try { return sessionStorage.getItem('reveillon-adm-senha') || senhaAdm; } catch (_) { return senhaAdm; } };
  const gravarSenhaAdm = (v) => { senhaAdm = v; try { if (v) sessionStorage.setItem('reveillon-adm-senha', v); else sessionStorage.removeItem('reveillon-adm-senha'); } catch (_) { /* ignora */ } };

  function notaHtml(i) {
    const url = i.notaId ? notas[i.notaId] : '';
    const ver = url ? `<a class="nota-btn" href="${esc(url)}" target="_blank" rel="noopener">${ic('receipt')}<span>Ver nota fiscal</span></a>` : '';
    if (!ADM) return ver ? `<div class="nota-acoes">${ver}</div>` : '';
    if (!i.notaId) return '<div class="nota-acoes"><span class="sub">Sem ID na planilha: preencha a coluna ID para anexar a nota.</span></div>';
    const id = esc(i.notaId);
    return `<div class="nota-acoes">${ver}
      <button type="button" class="nota-btn nota-btn--adm" data-nota="anexar" data-id="${id}">${ic('camera')}<span>${url ? 'Trocar nota' : 'Anexar nota'}</span></button>
      ${url ? `<button type="button" class="nota-btn nota-btn--adm" data-nota="remover" data-id="${id}">${ic('xmark')}<span>Remover</span></button>` : ''}</div>`;
  }

  const avisoNota = (texto, erro) => {
    const el = document.getElementById('nota-status');
    if (!el) return;
    el.textContent = texto; el.classList.toggle('err', Boolean(erro));
    clearTimeout(notaTimer);
    if (texto && !texto.endsWith('…')) notaTimer = setTimeout(() => { el.textContent = ''; }, 6000);
  };

  async function carregarNotas() {
    try {
      const r = await feedFetch('/api/notas');
      const novas = r.notas || {};
      if (JSON.stringify(novas) === JSON.stringify(notas)) return;
      notas = novas;
      if (currentRoute() === 'gastos' && !notaOcupada) render(false);
    } catch (_) { /* sem R2 configurado ou fora do ar: os gastos continuam normais, só sem os links */ }
  }

  // Chama a API de notas com a senha de administração; se estiver errada, pergunta de novo uma vez.
  async function notaFetch(url, opts) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      let senha = lerSenhaAdm();
      if (!senha) {
        senha = (window.prompt(tentativa ? 'Senha incorreta. Digite a senha de administração:' : 'Senha de administração:') || '').trim();
        if (!senha) throw new Error('Operação cancelada.');
        gravarSenhaAdm(senha);
      }
      try {
        return await feedFetch(url, { ...opts, headers: { ...(opts.headers || {}), 'x-admin': senha } });
      } catch (e) {
        if (e.codigo !== 'senha_admin_invalida') throw e;
        gravarSenhaAdm('');
        if (tentativa) throw new Error('Senha de administração incorreta.');
      }
    }
  }

  let notaInput = null;
  let notaAlvo = '';
  function garantirNotaInput() {
    if (notaInput) return notaInput;
    notaInput = document.createElement('input');
    notaInput.type = 'file'; notaInput.accept = 'image/*'; notaInput.hidden = true;
    document.body.appendChild(notaInput);
    notaInput.addEventListener('change', async () => {
      const f = notaInput.files && notaInput.files[0];
      const id = notaAlvo;
      notaInput.value = '';
      if (!f || !id || notaOcupada) return;
      notaOcupada = true;
      try {
        avisoNota('Preparando a foto…');
        const fonte = await carregarFonte(f);
        const rect = await window.Cropper.open(fonte);
        if (!rect) { avisoNota(''); return; }
        avisoNota('Enviando a nota fiscal…');
        const foto = await gerarFoto(fonte, rect, { lado: 2000, maxBytes: 1.8 * 1024 * 1024 });
        URL.revokeObjectURL(foto.url);
        const imagem = await blobParaBase64(foto.blob);
        const r = await notaFetch('/api/notas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, imagem }) });
        notas = { ...notas, [r.id]: r.url };
        avisoNota('Nota fiscal salva.');
      } catch (e) {
        if (e.message !== 'login') avisoNota(e.message, true);
      } finally {
        notaOcupada = false;
        if (currentRoute() === 'gastos') { const t = document.getElementById('nota-status'); const msg = t ? [t.textContent, t.classList.contains('err')] : null; render(false); if (msg && msg[0]) avisoNota(msg[0], msg[1]); }
      }
    });
    return notaInput;
  }

  function bindExpenses() {
    const lista = main.querySelector('.ledger');
    if (!lista || !ADM) return;
    lista.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-nota]');
      if (!b || notaOcupada) return;
      const id = b.dataset.id;
      if (b.dataset.nota === 'anexar') { notaAlvo = id; garantirNotaInput().click(); return; }
      if (!window.confirm(`Remover a nota fiscal do gasto ${id}?`)) return;
      notaOcupada = true;
      try {
        avisoNota('Removendo a nota…');
        await notaFetch(`/api/notas?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        const { [id]: _removida, ...resto } = notas;
        notas = resto;
        avisoNota('Nota fiscal removida.');
      } catch (err) {
        if (err.message !== 'login') avisoNota(err.message, true);
      } finally {
        notaOcupada = false;
        const t = document.getElementById('nota-status'); const msg = t ? [t.textContent, t.classList.contains('err')] : null;
        render(false); if (msg && msg[0]) avisoNota(msg[0], msg[1]);
      }
    });
  }

  // -------------------------------------------------------------------- cerveja
  // Cópia da aba CERVEJA da planilha; clicar no título de uma coluna ordena por ela.
  function beerRows(b) {
    const c = b.colunas[beerSort.col];
    const idx = b.linhas.map((l, i) => ({ l, i }));
    idx.sort((x, y) => {
      const a = x.l[beerSort.col], z = y.l[beerSort.col];
      let r;
      if (c.tipo === 'numero') r = (a.numero ?? -Infinity) - (z.numero ?? -Infinity) || 0;
      else r = byName.compare(a.texto, z.texto);
      return (r || byName.compare(x.l[0].texto, y.l[0].texto) || x.i - y.i) * (r ? beerSort.dir : 1);
    });
    return idx.map((x) => x.l);
  }

  function beerTable(b) {
    const head = b.colunas.map((c, i) => {
      const on = beerSort.col === i;
      const icon = on ? (beerSort.dir === 1 ? 'sort-up' : 'sort-down') : 'sort';
      const sort = on ? ` aria-sort="${beerSort.dir === 1 ? 'ascending' : 'descending'}"` : '';
      return `<th scope="col" class="${c.tipo === 'numero' ? 'num' : ''}"${sort}><button type="button" data-col="${i}">${esc(c.titulo)}${ic(icon)}</button></th>`;
    }).join('');
    const body = beerRows(b).map((l) => `<tr>${l.map((cel, i) => `<td class="${b.colunas[i].tipo === 'numero' ? 'num' : ''}">${esc(cel.texto)}</td>`).join('')}</tr>`).join('');
    const foot = Object.keys(b.totais).length
      ? `<tfoot><tr>${b.colunas.map((c, i) => `<td class="${c.tipo === 'numero' ? 'num' : ''}">${i === 0 ? 'Total' : (i in b.totais ? esc(String(b.totais[i]).replace('.', ',')) : '')}</td>`).join('')}</tr></tfoot>`
      : '';
    return `<div class="table-wrap"><table class="sheet"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>`;
  }

  function renderBeer() {
    const b = data.cerveja;
    const corpo = !b || !b.colunas.length
      ? '<p class="empty">A aba CERVEJA não pôde ser lida agora. Tente de novo em instantes.</p>'
      : (b.linhas.length ? `<div id="beer">${beerTable(b)}</div>` : '<p class="empty">Nenhuma linha na aba CERVEJA ainda.</p>');
    return `
      <h1 class="page">Gestão da Cana</h1>
      <p>Já colocou a sua?<br><small>PS: tem refri para as crianças? kkk</small></p>
      <section class="panel panel--tabela anim" aria-label="Tabela de cerveja">${corpo}</section>
      ${footer()}`;
  }

  function bindBeer() {
    const box = document.getElementById('beer');
    if (!box) return;
    box.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-col]');
      if (!btn) return;
      const col = Number(btn.dataset.col);
      if (beerSort.col === col) beerSort.dir *= -1; else { beerSort.col = col; beerSort.dir = 1; }
      box.innerHTML = beerTable(data.cerveja);
      const again = box.querySelector(`button[data-col="${col}"]`);
      if (again) again.focus();
    });
  }

  // ----------------------------------------------------------------------- feed
  // Timeline de fotos. O botão "+" abre a escolha da foto; depois da escolha, uma folha pede a
  // legenda e o nome (opcional). A foto é reduzida no aparelho antes de subir.
  const feedState = { itens: [], temMais: false, carregado: false, erro: '', enviando: false, autor: '', legenda: '', foto: null, fonte: null, rect: null };
  let feedTimer = null;
  let statusTimer = null;
  const stopFeedTimer = () => { clearInterval(feedTimer); feedTimer = null; };
  const lerAutor = () => { try { return localStorage.getItem('reveillon-autor') || ''; } catch (_) { return ''; } };
  const guardarAutor = (v) => { try { localStorage.setItem('reveillon-autor', v); } catch (_) { /* ok */ } };
  const quando = (iso) => {
    const min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.floor(min / 60)} h`;
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', ' às');
  };

  async function feedFetch(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const pass = getPass();
    if (pass) headers['x-senha'] = pass;
    const res = await fetch(url, { ...opts, headers, cache: 'no-store' });
    if (res.status === 401) { clearPass(); showLoginForm(Boolean(pass)); throw new Error('login'); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.detalhe || `Erro ${res.status}`); e.status = res.status; e.codigo = body.erro; throw e; }
    return body;
  }

  function postHtml(p) {
    const alt = esc(p.legenda || (p.autor ? `Foto de ${p.autor}` : 'Foto do feed'));
    const legenda = p.legenda ? `<p class="post-cap">${esc(p.legenda)}</p>` : '';
    return `<article class="panel post">
      <button type="button" class="post-open" data-src="${esc(p.imagem)}" data-alt="${alt}" aria-label="Ver a foto em tela cheia">
        <img class="post-img" src="${esc(p.imagem)}" width="${p.largura}" height="${p.altura}" loading="lazy" decoding="async" alt="${alt}">
      </button>
      ${legenda}
      <p class="post-meta">${p.autor ? `<span>${esc(p.autor)}</span>` : ''}<span>${esc(quando(p.criadoEm))}</span></p>
    </article>`;
  }

  function feedListHtml() {
    if (feedState.erro && !feedState.itens.length) return `<p class="note">${ic('info')}<span>${esc(feedState.erro)}</span></p>`;
    if (!feedState.carregado) return '<p class="state">Carregando…</p>';
    if (!feedState.itens.length) return '<p class="empty">Ainda não há fotos. Toque no + para publicar a primeira.</p>';
    return feedState.itens.map(postHtml).join('')
      + (feedState.temMais ? `<button type="button" class="btn btn--ghost" id="feed-mais">Ver fotos mais antigas</button>` : '');
  }

  function renderFeed() {
    if (!feedState.autor) feedState.autor = lerAutor();
    return `<div class="feed">
      <h1 class="sr-only">Feed</h1>
      <button type="button" class="fab" id="feed-add" aria-label="Publicar uma foto">${ic('plus')}</button>
      <input type="file" id="feed-file" accept="image/*" hidden>
      <input type="file" id="feed-cam" accept="image/*" capture="environment" hidden>
      <p class="feed-status" id="feed-status" role="status"></p>
      <div id="feed-list" class="feed" aria-live="polite">${feedListHtml()}</div>
    </div>
    <dialog class="sheet sheet--small" id="feed-choose" aria-labelledby="choose-title">
      <div class="sheet-head"><h2 id="choose-title">Adicionar foto</h2>
        <button type="button" class="icon-btn" id="choose-close" aria-label="Fechar">${ic('xmark')}</button></div>
      <button type="button" class="btn btn--ghost choice" id="choose-cam">${ic('camera')}<span>Abrir a câmera</span></button>
      <button type="button" class="btn btn--ghost choice" id="choose-gal">${ic('images')}<span>Escolher da galeria</span></button>
    </dialog>
    <dialog class="sheet" id="feed-sheet" aria-labelledby="feed-sheet-title">
      <div class="sheet-head"><h2 id="feed-sheet-title">Nova publicação</h2>
        <button type="button" class="icon-btn" id="feed-close" aria-label="Fechar">${ic('xmark')}</button></div>
      <img class="preview" id="feed-preview" alt="Prévia da foto escolhida">
      <label class="sr-only" for="feed-legenda">Legenda</label>
      <textarea id="feed-legenda" maxlength="500" placeholder="Escreva uma legenda…"></textarea>
      <label class="sr-only" for="feed-autor">Seu nome (opcional)</label>
      <input type="text" id="feed-autor" maxlength="40" autocomplete="name" placeholder="Seu nome (opcional)">
      <p class="composer-msg" id="feed-msg" role="status"></p>
      <div class="sheet-actions">
        <button type="button" class="btn btn--ghost feed-crop" id="feed-crop">${ic('crop')}<span>Cortar</span></button>
        <button type="button" class="btn btn--ghost" id="feed-cancel">Cancelar</button>
        <button type="button" class="btn" id="feed-send">${ic('paper-plane')}<span>Publicar</span></button>
      </div>
    </dialog>
    <dialog class="viewer" id="feed-viewer" aria-label="Foto ampliada">
      <button type="button" class="icon-btn viewer-close" id="viewer-close" aria-label="Fechar">${ic('xmark')}</button>
      <img id="viewer-img" alt="">
    </dialog>`;
  }

  // Abre a foto já na orientação correta e limita o lado maior a 2400 px (base do corte).
  async function carregarFonte(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) {
      bmp = await new Promise((ok, falha) => {
        const img = new Image(); const u = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(u); ok(img); };
        img.onerror = () => { URL.revokeObjectURL(u); falha(new Error('Não foi possível abrir essa foto. Tente outra.')); };
        img.src = u;
      });
    }
    const w0 = bmp.naturalWidth || bmp.width, h0 = bmp.naturalHeight || bmp.height;
    const escala = Math.min(1, 2400 / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * escala)); canvas.height = Math.max(1, Math.round(h0 * escala));
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
    return canvas;
  }

  // Recorta `rect` (px da fonte), reduz o lado maior (1600 px por padrão) e gera JPEG de até ~1,5 MB.
  async function gerarFoto(fonte, rect, { lado = 1600, maxBytes = 1.5 * 1024 * 1024 } = {}) {
    const r = rect || { x: 0, y: 0, w: fonte.width, h: fonte.height };
    const escala = Math.min(1, lado / Math.max(r.w, r.h));
    const w = Math.max(1, Math.round(r.w * escala)), h = Math.max(1, Math.round(r.h * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(fonte, r.x, r.y, r.w, r.h, 0, 0, w, h);
    let blob = null;
    for (const q of [0.85, 0.75, 0.65, 0.55, 0.45]) {
      blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', q));
      if (blob && blob.size <= maxBytes) break;
    }
    if (!blob) throw new Error('Não foi possível preparar essa foto. Tente outra.');
    return { blob, w, h, url: URL.createObjectURL(blob) };
  }

  const blobParaBase64 = (blob) => new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => falha(new Error('Não foi possível ler a foto.'));
    r.readAsDataURL(blob);
  });

  async function carregarFeed({ mais = false } = {}) {
    try {
      const antes = mais && feedState.itens.length ? `?antes=${feedState.itens.at(-1).id}` : '';
      const r = await feedFetch(`/api/feed${antes}`);
      feedState.itens = mais ? feedState.itens.concat(r.itens) : r.itens;
      feedState.temMais = r.temMais;
      feedState.erro = '';
    } catch (e) {
      if (e.message === 'login') return;
      feedState.erro = e.message;
    }
    feedState.carregado = true;
    atualizarListaFeed();
  }

  function atualizarListaFeed() {
    const lista = document.getElementById('feed-list');
    if (!lista || currentRoute() !== 'feed') return;
    lista.innerHTML = feedListHtml();
    const mais = document.getElementById('feed-mais');
    if (mais) mais.addEventListener('click', () => { mais.disabled = true; carregarFeed({ mais: true }); });
  }

  function bindFeed() {
    const $ = (id) => document.getElementById(id);
    const sheet = $('feed-sheet'), file = $('feed-file'), cam = $('feed-cam'), choose = $('feed-choose'), msg = $('feed-msg'), status = $('feed-status');
    const legenda = $('feed-legenda'), autor = $('feed-autor'), send = $('feed-send'), add = $('feed-add');
    const aviso = (t, erro) => { msg.textContent = t; msg.classList.toggle('err', Boolean(erro)); };
    const avisoPagina = (t, erro) => {
      status.textContent = t; status.classList.toggle('err', Boolean(erro));
      clearTimeout(statusTimer);
      if (t) statusTimer = setTimeout(() => { status.textContent = ''; }, 5000);
    };
    const fechar = () => {
      if (sheet.open) sheet.close();
      if (feedState.foto) URL.revokeObjectURL(feedState.foto.url);
      feedState.foto = null; feedState.fonte = null; feedState.rect = null; feedState.legenda = ''; file.value = ''; cam.value = '';
    };

    add.addEventListener('click', () => choose.showModal());
    $('choose-close').addEventListener('click', () => choose.close());
    choose.addEventListener('click', (e) => { if (e.target === choose) choose.close(); });
    $('choose-cam').addEventListener('click', () => { choose.close(); cam.click(); });
    $('choose-gal').addEventListener('click', () => { choose.close(); file.click(); });
    const aoEscolher = async (input) => {
      const f = input.files && input.files[0];
      if (!f) return;
      add.disabled = true;
      avisoPagina('Preparando a foto…');
      try {
        const fonte = await carregarFonte(f);
        avisoPagina('');
        const rect = await window.Cropper.open(fonte);
        if (!rect) { input.value = ''; add.disabled = false; return; }
        avisoPagina('Preparando a foto…');
        const nova = await gerarFoto(fonte, rect);
        if (feedState.foto) URL.revokeObjectURL(feedState.foto.url);
        feedState.foto = nova; feedState.fonte = fonte; feedState.rect = rect;
        $('feed-preview').src = nova.url;
        legenda.value = feedState.legenda;
        autor.value = feedState.autor;
        aviso('');
        send.disabled = false; send.querySelector('span').textContent = 'Publicar';
        avisoPagina('');
        sheet.showModal();
        legenda.focus();
      } catch (e) { avisoPagina(e.message, true); }
      add.disabled = false;
      input.value = '';
    };
    $('feed-crop').addEventListener('click', async () => {
      if (!feedState.fonte || feedState.enviando) return;
      const rect = await window.Cropper.open(feedState.fonte, feedState.rect);
      if (!rect) return;
      try {
        const nova = await gerarFoto(feedState.fonte, rect);
        URL.revokeObjectURL(feedState.foto.url);
        feedState.foto = nova; feedState.rect = rect;
        $('feed-preview').src = nova.url;
      } catch (e) { aviso(e.message, true); }
    });
    file.addEventListener('change', () => aoEscolher(file));
    cam.addEventListener('change', () => aoEscolher(cam));

    legenda.addEventListener('input', () => { feedState.legenda = legenda.value; });
    autor.addEventListener('input', () => { feedState.autor = autor.value; });
    $('feed-close').addEventListener('click', () => { if (!feedState.enviando) fechar(); });
    $('feed-cancel').addEventListener('click', () => { if (!feedState.enviando) fechar(); });
    sheet.addEventListener('cancel', (e) => { if (feedState.enviando) e.preventDefault(); else fechar(); });
    sheet.addEventListener('click', (e) => { if (e.target === sheet && !feedState.enviando) fechar(); }); // toque fora

    send.addEventListener('click', async () => {
      if (!feedState.foto || feedState.enviando) return;
      feedState.enviando = true; send.disabled = true; send.querySelector('span').textContent = 'Publicando…'; aviso('');
      const nome = feedState.autor.trim();
      try {
        const imagem = await blobParaBase64(feedState.foto.blob);
        const post = await feedFetch('/api/feed', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ autor: nome, legenda: feedState.legenda, imagem }),
        });
        guardarAutor(nome);
        feedState.erro = ''; feedState.carregado = true;
        feedState.itens = [post, ...feedState.itens];
        feedState.enviando = false;
        fechar();
        atualizarListaFeed();
        avisoPagina('Foto publicada.');
      } catch (e) {
        feedState.enviando = false;
        if (e.message !== 'login') { send.disabled = false; send.querySelector('span').textContent = 'Publicar'; aviso(e.message, true); }
      }
    });

    // Foto em tela cheia: acompanha a rotação do aparelho (se a rotação automática estiver ligada).
    const viewer = $('feed-viewer'), vimg = $('viewer-img');
    $('feed-list').addEventListener('click', (e) => {
      const b = e.target.closest('.post-open');
      if (!b) return;
      vimg.src = b.dataset.src; vimg.alt = b.dataset.alt;
      viewer.showModal();
    });
    viewer.addEventListener('click', () => viewer.close()); // toque em qualquer lugar fecha
    $('viewer-close').addEventListener('click', (e) => { e.stopPropagation(); viewer.close(); });
    viewer.addEventListener('close', () => { vimg.removeAttribute('src'); });

    atualizarListaFeed();
    // Enquanto a aba está aberta, busca fotos novas a cada 30 s (sem mexer no que está sendo digitado).
    stopFeedTimer();
    feedTimer = setInterval(() => { if (!document.hidden && !feedState.enviando) carregarFeed(); }, 30 * 1000);
    carregarFeed();
  }

  // -------------------------------------------------------- estados e carga
  let memoryPass = '';
  const getPass = () => { try { return localStorage.getItem('reveillon-senha') || memoryPass; } catch (_) { return memoryPass; } };
  const clearPass = () => { memoryPass = ''; try { localStorage.removeItem('reveillon-senha'); } catch (_) { /* ignora */ } };

  function showLoginForm(wrong) {
    main.innerHTML = `<div class="login">
      <h1 class="page">Entrar</h1>
      <p class="lede">Digite a senha que o organizador passou para o grupo.</p>
      <form id="login">
        <label for="senha" class="sub">Senha</label>
        <input id="senha" type="password" autocomplete="current-password" required>
        ${wrong ? '<p class="err" role="alert">Senha incorreta. Tente de novo.</p>' : ''}
        <button class="btn" type="submit">Entrar</button>
      </form></div>`;
    document.getElementById('senha').focus();
    document.getElementById('login').addEventListener('submit', (e) => {
      e.preventDefault();
      memoryPass = document.getElementById('senha').value;
      try { localStorage.setItem('reveillon-senha', memoryPass); } catch (_) { /* modo privado */ }
      load();
    });
  }

  function showError(detail) {
    main.innerHTML = `<div class="state"><strong>Não foi possível ler a planilha agora</strong>
      Tente de novo em alguns minutos. Se continuar, avise quem organiza a viagem.
      ${detail ? `<br><small class="sub">${esc(detail)}</small>` : ''}
      <p style="margin-top:16px"><button class="btn" id="retry" type="button">Tentar de novo</button></p></div>`;
    document.getElementById('retry').addEventListener('click', () => load());
  }

  async function load(silent) {
    if (!silent) main.innerHTML = '<p class="state">Carregando…</p>';
    try {
      const headers = {};
      const pass = getPass();
      if (pass) headers['x-senha'] = pass;
      const res = await fetch('/api/dados', { headers, cache: 'no-store' });
      if (res.status === 401) { const had = Boolean(pass); clearPass(); showLoginForm(had); return; }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detalhe || `Erro ${res.status}`);
      data = body;
      render(!silent);
      carregarNotas();
    } catch (err) {
      if (!data) showError(err.message); // com dados na tela, mantém o que já está visível
    }
  }

  // O Feed fica escondido até 18/12; antes disso só abre quem entra com ?feed na URL.
  const FEED_LIBERA = '12-18';
  const feedLiberado = () => {
    if (new URLSearchParams(location.search).has('feed')) return true;
    return Boolean(data && data.viagem && data.hoje >= `${data.viagem.inicio.slice(0, 4)}-${FEED_LIBERA}`);
  };
  const currentRoute = () => {
    const r = location.hash.replace('#', '');
    if (r === 'feed' && !feedLiberado()) return 'inicio';
    return ROUTES[r] ? r : 'inicio';
  };

  function render(resetScroll) {
    if (!data) return;
    // Atualização automática não pode tirar o foco de quem está digitando na busca.
    if (!resetScroll && document.activeElement && document.activeElement.id === 'q') return;
    if (!resetScroll && currentRoute() === 'feed') return; // o feed se atualiza sozinho; não apagar o que está sendo digitado
    const route = currentRoute();
    const view = ROUTES[route];
    document.getElementById('brand').textContent = data.titulo;
    document.title = `${view.title} · ${data.titulo}`;
    document.querySelectorAll('.tabs a').forEach((a) => {
      if (a.dataset.route === 'feed') a.hidden = !feedLiberado();
      if (a.dataset.route === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const y = window.scrollY;
    stopTick();
    stopFeedTimer();
    main.dataset.route = route;
    main.innerHTML = view.render();
    if (route === 'casa' || route === 'comida') bindPeople(route);
    if (route === 'inicio') bindHome();
    if (route === 'cerveja') bindBeer();
    if (route === 'gastos') bindExpenses();
    if (route === 'feed') bindFeed();
    if (resetScroll) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); } else { window.scrollTo(0, y); }
  }

  window.addEventListener('hashchange', () => render(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
  setInterval(() => { if (!document.hidden && data) load(true); }, 60 * 1000);

  load();
})();
