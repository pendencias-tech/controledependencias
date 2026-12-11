// ============================================================
//  CONTROLE DE PENDÊNCIAS — app.js
// ============================================================

// ---------- Estado global ----------
const CHAVE_OPCOES = 'pendencias_opcoes_v1';

const OPCOES_PADRAO = {
  setores: ['A Pagar', 'A Receber'],
  bancos: ['Brasil', 'Bradesco', 'Santander 2971-4', 'Santander 3617-4'],
  status: ['Pendente', 'Resolvido'],
};

const MAPA_CAMPOS = {
  setores: 'setor',
  bancos: 'banco',
  status: 'status',
};

const MAPA_INPUTS = {
  setores: 'novaOpcaoSetores',
  bancos: 'novaOpcaoBancos',
  status: 'novaOpcaoStatus',
};

const MAPA_LISTAS = {
  setores: 'listaOpcoesSetores',
  bancos: 'listaOpcoesBancos',
  status: 'listaOpcoesStatus',
};

// Quantidade de registros repetidos removidos automaticamente ao abrir o sistema
let duplicatasRemovidasNaCarga = 0;

let pendencias = carregarDados();
let opcoes = carregarOpcoes();
let editandoId = null;
let excluindoId = null;

// ---------- Utilitários ----------
function gerarId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Aviso flutuante para mensagens rápidas (duplicidade, limpeza de dados etc.)
let temporizadorAvisoApp = null;

function mostrarAvisoApp(texto, tipo) {
  let el = document.getElementById('avisoApp');
  if (!el) {
    el = document.createElement('div');
    el.id = 'avisoApp';
    el.setAttribute('role', 'alert');
    document.body.appendChild(el);
  }

  el.className = 'aviso-nuvem aviso-app aviso-' + (tipo || 'ok');
  el.textContent = texto;
  void el.offsetWidth;
  el.classList.add('visivel');

  clearTimeout(temporizadorAvisoApp);
  temporizadorAvisoApp = setTimeout(() => el.classList.remove('visivel'), 7000);
}

// ---------- Modo somente leitura ----------
function somenteLeituraAtiva() {
  return Boolean(
    window.Nuvem &&
    typeof window.Nuvem.modoSomenteLeitura === 'function' &&
    window.Nuvem.modoSomenteLeitura()
  );
}

function avisarSomenteLeitura() {
  alert(
    'Seu acesso é somente de visualização.\n\n' +
    'Peça ao administrador o nível "cadastrar e editar" no menu ' +
    '☰ Ações → 👥 Gerenciar acessos para incluir, editar ou excluir pendências.'
  );
}

// Converte qualquer valor (inclusive "R$ 1.234,56") em número
function paraNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (valor === null || valor === undefined) return 0;

  let texto = String(valor).replace(/[^\d,.-]/g, '');
  if (texto.includes(',')) {
    // Formato brasileiro: 1.234,56
    texto = texto.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(texto)) {
    // Ponto usado como separador de milhar: 1.500
    texto = texto.replace(/\./g, '');
  }
  const numero = parseFloat(texto);
  return Number.isFinite(numero) ? numero : 0;
}

// Valida uma data no formato AAAA-MM-DD (inclusive dias inexistentes, como 30/02)
function dataISOValida(valor) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;

  const [ano, mes, dia] = valor.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));

  return data.getUTCFullYear() === ano
    && data.getUTCMonth() === mes - 1
    && data.getUTCDate() === dia;
}

// Garante que registros antigos/incompletos não quebrem a aplicação
function normalizarPendencia(registro) {
  const p = (registro && typeof registro === 'object') ? registro : {};
  const numero = Number(p.numero);
  const dataValida = dataISOValida(p.dataPagamento);
  const idLimpo = String(p.id || gerarId()).replace(/[^A-Za-z0-9_-]/g, '');
  const setorTexto = String(p.setor ?? '').trim();
  const statusTexto = String(p.status ?? '').trim();

  // Mantém opções personalizadas, normalizando apenas as conhecidas
  const setorNormalizado = setorTexto.toLowerCase() === 'a pagar' ? 'A Pagar'
    : setorTexto.toLowerCase() === 'a receber' ? 'A Receber'
      : setorTexto;
  const statusNormalizado = !statusTexto ? 'Pendente'
    : statusTexto.toLowerCase() === 'resolvido' ? 'Resolvido'
      : statusTexto.toLowerCase() === 'pendente' ? 'Pendente'
        : statusTexto;

  // Nota e AF são mutuamente exclusivas: uma preenchida, a outra recebe "-"
  let numeroNota = String(p.numeroNota ?? '').trim();
  let af = String(p.af ?? '').trim();
  const notaReal = numeroNota && numeroNota !== '-';
  const afReal = af && af !== '-';
  if (notaReal && !afReal) af = '-';
  else if (afReal && !notaReal) numeroNota = '-';
  else if (!notaReal && !afReal) { numeroNota = ''; af = ''; }

  return {
    id: idLimpo || gerarId(),
    numero: Number.isFinite(numero) && numero > 0 ? Math.trunc(numero) : 0,
    numeroNota,
    af,
    fornecedor: String(p.fornecedor ?? '').trim(),
    dataPagamento: dataValida ? p.dataPagamento : '',
    valorOriginal: paraNumero(p.valorOriginal),
    valorLiquido: paraNumero(p.valorLiquido),
    motivoPendencia: String(p.motivoPendencia ?? '').trim(),
    setor: setorNormalizado,
    responsavel: String(p.responsavel ?? '').trim(),
    banco: String(p.banco ?? '').trim(),
    status: statusNormalizado,
  };
}

// ---------- Duplicidade ----------
// Normaliza texto para comparar informações (sem acentos, minúsculo, espaços simples)
function normalizarTextoComparacao(valor) {
  return String(valor ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

// Códigos numéricos iguais não dependem de zeros à esquerda (00123 = 123)
function normalizarCodigo(valor) {
  const texto = normalizarTextoComparacao(valor);
  if (!texto || texto === '-') return '';
  return /^\d+$/.test(texto) ? texto.replace(/^0+(?=\d)/, '') : texto;
}

// Conteúdo completo usado quando o registro não tem nota nem AF
function conteudoComparacao(p) {
  return [
    normalizarTextoComparacao(p.fornecedor),
    String(p.dataPagamento || ''),
    paraNumero(p.valorOriginal).toFixed(2),
    paraNumero(p.valorLiquido).toFixed(2),
    normalizarTextoComparacao(p.motivoPendencia),
    normalizarTextoComparacao(p.setor),
    normalizarTextoComparacao(p.responsavel),
    normalizarTextoComparacao(p.banco),
    normalizarTextoComparacao(p.status),
  ].join('|');
}

// Lista as "identidades" do registro: nota, AF ou o conteúdo completo
function chavesDuplicidade(p) {
  const chaves = [];
  const nota = normalizarCodigo(p.numeroNota);
  const af = normalizarCodigo(p.af);

  if (nota) {
    chaves.push({
      chave: 'nota:' + nota,
      rotulo: `a nota "${String(p.numeroNota).trim()}"`,
      campo: 'numeroNota',
    });
  }
  if (af) {
    chaves.push({
      chave: 'af:' + af,
      rotulo: `a AF "${String(p.af).trim()}"`,
      campo: 'af',
    });
  }
  if (!chaves.length) {
    chaves.push({
      chave: 'registro:' + conteudoComparacao(p),
      rotulo: 'as mesmas informações (fornecedor, data e valores)',
      campo: '',
    });
  }

  return chaves;
}

// Retorna a pendência conflitante (ou null) e qual informação está repetida
function encontrarDuplicata(lista, dados, ignorarId) {
  const alvo = chavesDuplicidade(dados);
  if (!alvo.length) return null;

  for (const p of (Array.isArray(lista) ? lista : [])) {
    if (!p || p.id === ignorarId) continue;
    const atuais = new Set(chavesDuplicidade(p).map(item => item.chave));
    const repetida = alvo.find(item => atuais.has(item.chave));
    if (repetida) return { pendencia: p, rotulo: repetida.rotulo, campo: repetida.campo };
  }

  return null;
}

// Remove registros repetidos mantendo o primeiro de cada informação
function removerDuplicatas(lista) {
  const vistos = new Set();
  const unicos = [];
  const removidos = [];

  (Array.isArray(lista) ? lista : []).forEach(p => {
    const chaves = chavesDuplicidade(p);
    if (chaves.some(item => vistos.has(item.chave))) {
      removidos.push(p);
      return;
    }
    chaves.forEach(item => vistos.add(item.chave));
    unicos.push(p);
  });

  return { lista: unicos, removidos };
}

function carregarDados() {
  try {
    const raw = localStorage.getItem('pendencias_v1');
    const dados = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(dados)) return [];
    const normalizados = dados
      .filter(p => p && typeof p === 'object')
      .map(normalizarPendencia);

    // Limpa registros repetidos que já estavam salvos no navegador
    const { lista, removidos } = removerDuplicatas(normalizados);
    if (removidos.length) {
      duplicatasRemovidasNaCarga = removidos.length;
      try {
        localStorage.setItem('pendencias_v1', JSON.stringify(lista));
        // Faz a limpeza chegar também à nuvem na próxima sincronização
        localStorage.setItem('pendencias_envio_pendente_v1', '1');
      } catch { /* sem espaço: segue apenas com a lista em memória */ }
    }
    return lista;
  } catch {
    return [];
  }
}

function salvarDados(lista) {
  if (somenteLeituraAtiva()) {
    avisarSomenteLeitura();
    return false;
  }

  const origem = Array.isArray(lista) ? lista : pendencias;
  // Rede de segurança: nunca grava informações repetidas
  const { lista: dados, removidos } = removerDuplicatas(origem);
  if (removidos.length) {
    mostrarAvisoApp(
      `${removidos.length} registro(s) repetido(s) não foi(ram) salvo(s). ` +
      'Não é possível enviar informações repetidas.',
      'alerta'
    );
  }

  try {
    localStorage.setItem('pendencias_v1', JSON.stringify(dados));
    pendencias = dados;
    // Espelha na nuvem quando houver sessão (silencioso, em segundo plano)
    if (window.Nuvem) window.Nuvem.enviarPendencias(dados);
    return true;
  } catch (erro) {
    alert('Não foi possível salvar os dados. Verifique o espaço disponível no navegador.');
    return false;
  }
}

// ---------- Opções personalizáveis ----------
// Unifica a grafia das opções conhecidas (ex.: "resolvido" → "Resolvido")
function normalizarValorOpcao(grupo, valor) {
  const texto = String(valor ?? '').trim();
  const chave = texto.toLowerCase();

  if (grupo === 'setores') {
    if (chave === 'a pagar') return 'A Pagar';
    if (chave === 'a receber') return 'A Receber';
  }
  if (grupo === 'status') {
    if (chave === 'pendente') return 'Pendente';
    if (chave === 'resolvido') return 'Resolvido';
  }
  return texto;
}

function normalizarListaOpcoes(valor, padrao, grupo) {
  const origem = Array.isArray(valor) ? valor : padrao;
  const vistos = new Set();
  const lista = [];

  origem.forEach(item => {
    const texto = grupo ? normalizarValorOpcao(grupo, item) : String(item ?? '').trim();
    if (!texto) return;
    const chave = texto.toLowerCase();
    if (vistos.has(chave)) return;
    vistos.add(chave);
    lista.push(texto);
  });

  return lista.length ? lista : [...padrao];
}

function carregarOpcoes() {
  let salvo = {};
  try {
    salvo = JSON.parse(localStorage.getItem(CHAVE_OPCOES) || '{}') || {};
  } catch {
    salvo = {};
  }

  return {
    setores: normalizarListaOpcoes(salvo.setores, OPCOES_PADRAO.setores, 'setores'),
    bancos: normalizarListaOpcoes(salvo.bancos, OPCOES_PADRAO.bancos, 'bancos'),
    status: normalizarListaOpcoes(salvo.status, OPCOES_PADRAO.status, 'status'),
  };
}

function salvarOpcoes() {
  try {
    localStorage.setItem(CHAVE_OPCOES, JSON.stringify(opcoes));
    if (window.Nuvem) window.Nuvem.enviarOpcoes(opcoes);
    return true;
  } catch {
    alert('Não foi possível salvar as opções. Verifique o espaço disponível no navegador.');
    return false;
  }
}

function valoresEmUso(grupo) {
  const campo = MAPA_CAMPOS[grupo];
  return Array.from(new Set(
    pendencias
      .map(p => String(p[campo] ?? '').trim())
      .filter(Boolean)
  ));
}

function preencherSelect(id, valores, valorAtual, rotuloVazio) {
  const select = document.getElementById(id);
  if (!select) return;

  const lista = Array.from(new Set(
    (valores || [])
      .map(v => String(v ?? '').trim())
      .filter(Boolean)
  ));
  const atual = String(valorAtual ?? '').trim();
  if (atual && !lista.includes(atual)) lista.push(atual);

  select.innerHTML = `<option value="">${esc(rotuloVazio)}</option>` + lista
    .map(v => `<option value="${esc(v)}">${esc(v)}</option>`)
    .join('');
  select.value = atual;
}

function garantirValorSelect(id, valor) {
  const select = document.getElementById(id);
  if (!select) return;

  const texto = String(valor ?? '').trim();
  if (texto && !Array.from(select.options).some(o => o.value === texto)) {
    const opt = document.createElement('option');
    opt.value = texto;
    opt.textContent = texto;
    select.appendChild(opt);
  }
  select.value = texto;
}

function atualizarSelectsFiltros() {
  const mapa = {
    status: 'filtroStatus',
    setores: 'filtroSetor',
    bancos: 'filtroBanco',
  };

  Object.entries(mapa).forEach(([grupo, id]) => {
    const atual = document.getElementById(id)?.value || '';
    // Mantém no filtro valores usados por registros antigos
    const valores = [...opcoes[grupo], ...valoresEmUso(grupo)];
    preencherSelect(id, valores, atual, 'Todos');
  });
}

function atualizarSelectsModal() {
  const mapa = {
    setores: 'setor',
    bancos: 'banco',
    status: 'status',
  };

  Object.entries(mapa).forEach(([grupo, id]) => {
    const atual = document.getElementById(id)?.value || '';
    // Inclui valores usados por registros antigos que não estão mais nas opções
    const valores = [...opcoes[grupo], ...valoresEmUso(grupo)];
    preencherSelect(id, valores, atual, 'Selecione...');
  });
}

function statusPadrao() {
  return opcoes.status.includes('Pendente')
    ? 'Pendente'
    : (opcoes.status[0] || '');
}

function renderizarListaOpcoes() {
  Object.entries(MAPA_LISTAS).forEach(([grupo, id]) => {
    const lista = document.getElementById(id);
    if (!lista) return;

    const itens = opcoes[grupo];
    lista.innerHTML = itens.length
      ? itens.map((opcao, indice) => `
          <li class="opcao-item">
            <span>${esc(opcao)}</span>
            <button type="button" class="btn-opcao-remover"
              onclick="removerOpcao('${grupo}', ${indice})"
              title="Remover opção"
              aria-label="Remover ${esc(opcao)}">✕</button>
          </li>
        `).join('')
      : '<li class="opcoes-vazia">Nenhuma opção cadastrada.</li>';
  });
}

function abrirModalOpcoes() {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  renderizarListaOpcoes();
  document.getElementById('modalOpcoes').classList.add('aberto');
  setTimeout(() => document.getElementById('novaOpcaoSetores')?.focus(), 60);
}

function fecharModalOpcoes() {
  document.getElementById('modalOpcoes').classList.remove('aberto');
}

function fecharModalOpcoesOverlay(e) {
  if (e.target === document.getElementById('modalOpcoes')) fecharModalOpcoes();
}

function adicionarOpcao(event, grupo) {
  event.preventDefault();
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }

  const input = document.getElementById(MAPA_INPUTS[grupo]);
  if (!input) return;

  const valor = normalizarValorOpcao(grupo, input.value);
  if (!valor) {
    input.focus();
    return;
  }

  const duplicada = opcoes[grupo].some(
    item => item.toLowerCase() === valor.toLowerCase()
  );
  if (duplicada) {
    alert('Essa opção já existe.');
    input.select();
    return;
  }

  const anteriores = opcoes[grupo];
  opcoes[grupo] = [...anteriores, valor];
  if (!salvarOpcoes()) {
    opcoes[grupo] = anteriores;
    return;
  }

  input.value = '';
  atualizarSelectsFiltros();
  atualizarSelectsModal();
  renderizarListaOpcoes();
  renderizar();
  input.focus();
}

function removerOpcao(grupo, indice) {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  const valor = opcoes[grupo][indice];
  if (!valor) return;

  if (opcoes[grupo].length <= 1) {
    alert('É preciso manter pelo menos uma opção neste campo.');
    return;
  }

  if (!confirm(`Remover a opção "${valor}"? Os registros existentes não serão alterados.`)) {
    return;
  }

  const anteriores = opcoes[grupo];
  const novasOpcoes = [...anteriores];
  novasOpcoes.splice(indice, 1);
  opcoes[grupo] = novasOpcoes;
  if (!salvarOpcoes()) {
    opcoes[grupo] = anteriores;
    return;
  }

  atualizarSelectsFiltros();
  atualizarSelectsModal();
  renderizarListaOpcoes();
  renderizar();
}

function parseMoeda(str) {
  return paraNumero(str);
}

function formatarMoeda(el) {
  const digitos = el.value.replace(/\D/g, '');
  if (!digitos) { el.value = ''; return; }

  const numero = parseInt(digitos, 10) / 100;
  el.value = numero.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatarMoedaStr(val) {
  if (val === null || val === undefined || val === '') return '—';
  const numero = Number(val);
  if (!Number.isFinite(numero)) return '—';

  return 'R$ ' + numero.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatarData(iso) {
  if (!iso) return '—';
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!partes) return '—';
  return `${partes[3]}/${partes[2]}/${partes[1]}`;
}

function mesAno(iso) {
  // iso: "YYYY-MM-DD"
  if (!iso || !/^\d{4}-\d{2}/.test(iso)) return '';
  return iso.slice(0, 7); // "YYYY-MM"
}

function labelMesAno(str) {
  // str: "YYYY-MM"
  if (!str) return '';
  const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const [ano, mes] = str.split('-');
  const indice = parseInt(mes, 10) - 1;
  if (!ano || !meses[indice]) return str;
  return `${meses[indice]}/${ano}`;
}

function dataHojeISO() {
  const agora = new Date();
  const local = new Date(agora.getTime() - agora.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function mesesDistintos() {
  const set = new Set(pendencias.map(p => mesAno(p.dataPagamento)).filter(Boolean));
  return Array.from(set).sort().reverse();
}

function proximoNumero() {
  if (!pendencias.length) return 1;
  return Math.max(0, ...pendencias.map(p => Number(p.numero) || 0)) + 1;
}

// ---------- Filtros ----------
// Busca sem diferenciar maiúsculas/minúsculas e acentos ("joao" encontra "João")
function normalizarBusca(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getFiltros() {
  return {
    mes: document.getElementById('filtroMes').value,
    status: document.getElementById('filtroStatus').value,
    setor: document.getElementById('filtroSetor').value,
    banco: document.getElementById('filtroBanco').value,
    busca: document.getElementById('filtroBusca').value.toLowerCase().trim(),
  };
}

function limparFiltros() {
  document.getElementById('filtroMes').value = '';
  document.getElementById('filtroStatus').value = '';
  document.getElementById('filtroSetor').value = '';
  document.getElementById('filtroBanco').value = '';
  document.getElementById('filtroBusca').value = '';
  renderizar();
}

function correspondeFiltros(p, f, ignorarMes = false) {
  if (!ignorarMes && f.mes && mesAno(p.dataPagamento) !== f.mes) return false;
  if (f.status && p.status !== f.status) return false;
  if (f.setor && p.setor !== f.setor) return false;
  if (f.banco && p.banco !== f.banco) return false;
  if (f.busca) {
    const busca = normalizarBusca(f.busca);
    const haystack = normalizarBusca([
      p.fornecedor,
      p.numeroNota,
      p.af,
      p.responsavel,
      p.motivoPendencia,
      p.banco,
    ].join(' '));
    if (!haystack.includes(busca)) return false;
  }
  return true;
}

function filtrar(lista) {
  const f = getFiltros();
  return lista.filter(p => correspondeFiltros(p, f));
}

// Mesma filtragem, mas sem o mês — usada nos gráficos de tendência
function filtrarSemMes(lista) {
  const f = getFiltros();
  return lista.filter(p => correspondeFiltros(p, f, true));
}

function filtrarDashboard(lista) {
  // O dashboard mostra TODAS as pendências: apenas o mês de referência
  // escolhido no topo dele é aplicado. Os filtros da aba Lista
  // (status/setor/banco/busca) NÃO escondem mais dados do dashboard.
  const mesDashboard = String(document.getElementById('filtroDashboardMes')?.value || '');

  return lista.filter(p => !mesDashboard || mesAno(p.dataPagamento) === mesDashboard);
}

// ---------- Renderizar ----------
function renderizar() {
  renderizarTabs();
  renderizarTabela();
  renderizarDashboard();
  if (detalheAtual) renderizarPaginaDetalhe();
}

function renderizarTabs() {
  const container = document.getElementById('mesesTabs');
  const meses = mesesDistintos();
  const filtroMes = document.getElementById('filtroMes').value;

  if (!pendencias.length) { container.innerHTML = ''; return; }

  const abaTodos = `<button class="mes-tab ${filtroMes ? '' : 'ativo'}" onclick="selecionarMes('')">Todos</button>`;

  container.innerHTML = abaTodos + meses.map(m => {
    const ativo = filtroMes === m ? 'ativo' : '';
    return `<button class="mes-tab ${ativo}" onclick="selecionarMes('${m}')">${labelMesAno(m)}</button>`;
  }).join('');
}

function selecionarMes(m) {
  const atual = document.getElementById('filtroMes').value;
  document.getElementById('filtroMes').value = (!m || atual === m) ? '' : m;
  renderizar();
}

// ---------- Dashboard ----------
function somarValores(lista) {
  return lista.reduce((s, p) => s + (Number(p.valorLiquido) || 0), 0);
}

// Devolução de um registro: quanto o valor original excede o valor líquido
function devolucaoDe(p) {
  return Math.max(0, (Number(p.valorOriginal) || 0) - (Number(p.valorLiquido) || 0));
}

// Valor total de uma pendência: usa o maior valor registrado (original ou
// líquido). Assim o ranking mostra o valor real mesmo quando os dois campos
// estão com o mesmo valor nos dados.
function valorDaPendencia(p) {
  return Math.max(Number(p.valorOriginal) || 0, Number(p.valorLiquido) || 0);
}

function ehDevolucao(p) {
  return devolucaoDe(p) > 0;
}

function somarOriginal(lista) {
  return lista.reduce((s, p) => s + (Number(p.valorOriginal) || 0), 0);
}

function somarDevolvido(lista) {
  return lista.reduce((s, p) => s + devolucaoDe(p), 0);
}

function percentual(parte, total) {
  if (!total) return 0;
  return Math.round((parte / total) * 100);
}

function formatarMoedaCurta(valor) {
  const numero = Number(valor) || 0;
  const absoluto = Math.abs(numero);

  if (absoluto >= 1000000) {
    return 'R$ ' + (numero / 1000000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    }) + ' mi';
  }
  if (absoluto >= 1000) {
    return 'R$ ' + (numero / 1000).toLocaleString('pt-BR', {
      maximumFractionDigits: 1,
    }) + ' mil';
  }
  return formatarMoedaStr(numero);
}

function cardResumo(classe, rotulo, valor, complemento) {
  return `
    <div class="resumo-card ${classe}">
      <div class="label">${rotulo}</div>
      <div class="valor-num">${valor}</div>
      ${complemento ? `<div class="valor-sub">${complemento}</div>` : ''}
    </div>
  `;
}

// Cartão de indicador (KPI) do dashboard
function kpiCard(classe, rotulo, icone, valor, sub, badge) {
  return `
    <div class="resumo-card kpi ${classe}">
      <div class="kpi-topo">
        <span class="label">${rotulo}</span>
        <span class="kpi-icone" aria-hidden="true">${icone}</span>
      </div>
      <div class="kpi-meio">
        <div class="valor-num">${valor}</div>
        ${badge ? `<span class="kpi-badge">${badge}</span>` : ''}
      </div>
      ${sub ? `<div class="valor-sub">${sub}</div>` : ''}
    </div>
  `;
}

let periodoEvolucaoMeses = 6;

function renderizarDashboard() {
  const selectMes = document.getElementById('filtroDashboardMes');
  let mesDashboard = String(selectMes?.value || '');

  const meses = Array.from(new Set(
    pendencias
      .map(p => mesAno(p.dataPagamento))
      .filter(Boolean)
  )).sort().reverse();

  if (selectMes) {
    selectMes.innerHTML = '<option value="">Geral</option>' + meses
      .map(m => `<option value="${esc(m)}">${esc(labelMesAno(m))}</option>`)
      .join('');
    // Se o mês selecionado deixou de existir (registros excluídos), volta para "Geral"
    if (mesDashboard && !meses.includes(mesDashboard)) mesDashboard = '';
    selectMes.value = mesDashboard;
  }

  const lista = filtrarDashboard(pendencias);

  const pago = somarOriginal(lista);
  // Valor total das pendências: funciona mesmo quando valor original e
  // líquido estão com o mesmo valor nos dados
  const devolvido = lista.reduce((s, p) => s + valorDaPendencia(p), 0);
  const liquido = somarValores(lista);
  const totalDevolucoes = lista.length;
  const taxaDevolucao = percentual(devolvido, pago);

  const periodo = document.getElementById('dashboardPeriodo');
  if (periodo) {
    periodo.textContent = mesDashboard
      ? `Referência: ${labelMesAno(mesDashboard)}`
      : 'Todos os meses';
  }

  document.getElementById('resumoContainer').innerHTML = [
    kpiCard('pago', 'Total pago', '💳', formatarMoedaStr(pago), 'Soma dos pagamentos no período'),
    kpiCard('devolvido', 'Total de pendências', '🔄', formatarMoedaStr(devolvido), '', `${taxaDevolucao}% do pago`),
    kpiCard('liquido', 'Valor líquido', '⚖️', formatarMoedaStr(liquido), 'Pago menos pendências'),
    kpiCard('devolucoes', 'Pendências', '📋', String(totalDevolucoes), 'Registros no período'),
  ].join('');

  renderizarGraficoDevolucoes();
  renderizarStatusMes();
  renderizarTopFornecedores(lista);
  renderizarTaxaDevolucao(pago, devolvido);
  renderizarDevolucoesPorBanco(lista);
  renderizarUltimasDevolucoes(lista);
  renderizarDevolucoesPorFilial(lista);
}

function ultimosMeses(base, quantidade) {
  const referencia = /^\d{4}-\d{2}$/.test(base || '')
    ? base
    : dataHojeISO().slice(0, 7);
  const [ano, mes] = referencia.split('-').map(Number);
  const meses = [];

  for (let i = quantidade - 1; i >= 0; i--) {
    const data = new Date(ano, mes - 1 - i, 1);
    meses.push(
      `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}`
    );
  }
  return meses;
}

function criarCurvaLinha(pontos) {
  if (!pontos.length) return '';
  if (pontos.length < 2) {
    return `M ${pontos[0].x} ${pontos[0].y}`;
  }

  let d = `M ${pontos[0].x} ${pontos[0].y}`;
  for (let i = 0; i < pontos.length - 1; i++) {
    const p0 = pontos[Math.max(0, i - 1)];
    const p1 = pontos[i];
    const p2 = pontos[i + 1];
    const p3 = pontos[Math.min(pontos.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function passoEscala(valor) {
  if (!Number.isFinite(valor) || valor <= 0) return 1;

  const expoente = Math.floor(Math.log10(valor));
  const base = Math.pow(10, expoente);
  const fracao = valor / base;
  const opcoes = [1, 2, 2.5, 3, 4, 5, 10];
  const passo = opcoes.find(opcao => fracao <= opcao) || 10;

  return passo * base;
}

function renderizarGraficoDevolucoes() {
  const el = document.getElementById('graficoEvolucao');
  if (!el) return;

  const mesDashboard = String(document.getElementById('filtroDashboardMes')?.value || '');
  const base = mesDashboard || dataHojeISO().slice(0, 7);
  const dados = filtrarSemMes(pendencias);

  let meses;
  if (periodoEvolucaoMeses > 0) {
    meses = ultimosMeses(base, periodoEvolucaoMeses);
  } else {
    const todos = Array.from(new Set(
      dados.map(p => mesAno(p.dataPagamento)).filter(Boolean)
    )).sort().filter(mes => mes <= base);
    meses = todos.length ? todos : ultimosMeses(base, 6);
  }

  const itens = meses.map(mes => {
    const doMes = dados.filter(p => mesAno(p.dataPagamento) === mes);
    return {
      mes,
      pago: somarOriginal(doMes),
      devolvido: somarDevolvido(doMes),
    };
  });

  const maiorValor = Math.max(...itens.map(i => i.pago), 0);
  if (!maiorValor) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  // Usa a largura real do card: mantém textos e pontos proporcionais em qualquer tela
  const larguraConteudo = el.clientWidth ? el.clientWidth - 20 : 600;
  const width = Math.max(260, Math.round(larguraConteudo));
  const height = Math.max(230, Math.min(340, Math.round(width * 0.42)));

  const padding = {
    left: width < 420 ? 62 : 74,
    right: 24,
    top: 34,
    bottom: 44,
  };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  // Escala arredondada para os valores do eixo Y não ficarem espremidos
  const passoY = passoEscala(maiorValor / 4);
  const escalaMaxima = passoY * 4;
  const ticks = [0, 1, 2, 3, 4].map(indice => passoY * indice);

  const x = (indice) => itens.length === 1
    ? padding.left + chartW / 2
    : padding.left + (indice * chartW) / (itens.length - 1);
  const y = (valor) => padding.top + (1 - valor / escalaMaxima) * chartH;

  const pontosPago = itens.map((item, indice) => ({ x: x(indice), y: y(item.pago) }));
  const pontosDevolvido = itens.map((item, indice) => ({ x: x(indice), y: y(item.devolvido) }));
  const linhaPago = criarCurvaLinha(pontosPago);
  const linhaDevolvido = criarCurvaLinha(pontosDevolvido);
  const baseArea = padding.top + chartH;
  const areaPago = itens.length > 1
    ? `${linhaPago} L ${pontosPago[pontosPago.length - 1].x.toFixed(2)} ${baseArea.toFixed(2)} L ${pontosPago[0].x.toFixed(2)} ${baseArea.toFixed(2)} Z`
    : '';

  const mostrarAno = width >= 560;
  const rotuloMes = (mes) => {
    const rotulo = labelMesAno(mes);
    return mostrarAno ? rotulo : rotulo.split('/')[0];
  };
  const rotuloEixo = (valor) => {
    const rotulo = formatarMoedaCurta(valor);
    return width < 420 ? rotulo.replace(/^R\$\s*/, '') : rotulo;
  };
  // Evita rótulos sobrepostos em telas estreitas
  const espacoRotulo = chartW / Math.max(1, itens.length - 1);
  const passoRotulo = Math.max(1, Math.ceil(46 / Math.max(1, espacoRotulo)));

  el.innerHTML = `
    <svg class="grafico-evolucao-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pagamentos e pendências ao longo do tempo">
      <defs>
        <linearGradient id="gradPago" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ea580c" stop-opacity="0.30" />
          <stop offset="100%" stop-color="#ea580c" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${ticks.map(valor => `
        <line x1="${padding.left}" y1="${y(valor).toFixed(2)}" x2="${(padding.left + chartW).toFixed(2)}" y2="${y(valor).toFixed(2)}" stroke="rgba(148,163,184,.14)" stroke-width="1" />
        <text x="${padding.left - 10}" y="${y(valor).toFixed(2)}" text-anchor="end" dominant-baseline="middle" font-size="10.5">${rotuloEixo(valor)}</text>
      `).join('')}
      ${areaPago ? `<path d="${areaPago}" fill="url(#gradPago)" />` : ''}
      ${itens.length > 1 ? `<path d="${linhaDevolvido}" fill="none" stroke="#f59e0b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />` : ''}
      ${itens.length > 1 ? `<path d="${linhaPago}" fill="none" stroke="#ea580c" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />` : ''}
      ${itens.map((item, indice) => {
        const ancora = itens.length === 1 ? 'middle' : indice === 0 ? 'start' : indice === itens.length - 1 ? 'end' : 'middle';
        return `
          <circle cx="${pontosPago[indice].x.toFixed(2)}" cy="${pontosPago[indice].y.toFixed(2)}" r="4.5"
            class="ponto-pago" onclick="selecionarMesEvolucao('${esc(item.mes)}')" style="cursor:pointer">
            <title>${esc(labelMesAno(item.mes))} · Pago: ${esc(formatarMoedaStr(item.pago))}</title>
          </circle>
          <circle cx="${pontosDevolvido[indice].x.toFixed(2)}" cy="${pontosDevolvido[indice].y.toFixed(2)}" r="4.5"
            class="ponto-devolvido" onclick="selecionarMesEvolucao('${esc(item.mes)}')" style="cursor:pointer">
            <title>${esc(labelMesAno(item.mes))} · Pendências: ${esc(formatarMoedaStr(item.devolvido))}</title>
          </circle>
          ${(itens.length - 1 - indice) % passoRotulo === 0
            ? `<text x="${pontosPago[indice].x.toFixed(2)}" y="${height - 18}" text-anchor="${ancora}" font-size="${width < 480 ? 10 : 11}">${rotuloMes(item.mes)}</text>`
            : ''}
        `;
      }).join('')}
    </svg>
  `;
}

function selecionarPeriodoEvolucao(meses) {
  periodoEvolucaoMeses = Number(meses) || 0;
  document.querySelectorAll('#periodosEvolucao .dash-periodo-btn').forEach(btn => {
    btn.classList.toggle('ativo', Number(btn.dataset.meses) === periodoEvolucaoMeses);
  });
  renderizarGraficoDevolucoes();
}

function selecionarMesEvolucao(mes) {
  abrirDetalheEmNovaGuia('evolucao', mes, 'dashboard');
}

function donutHTML(itens, rotuloCentro, valorCentro, formatador) {
  const total = itens.reduce((s, i) => s + i.valor, 0);
  if (!total) {
    return '<div class="grafico-vazio">Sem dados para exibir.</div>';
  }

  const fmt = typeof formatador === 'function'
    ? formatador
    : valor => String(valor);

  let acumulado = 0;
  const segmentos = itens.map(item => {
    const inicio = (acumulado / total) * 360;
    acumulado += item.valor;
    const fim = (acumulado / total) * 360;
    return `${item.cor} ${inicio}deg ${fim}deg`;
  }).join(', ');

  return `
    <div class="donut-wrap">
      <div class="donut" style="background: conic-gradient(${segmentos});"
        role="img" aria-label="${esc(rotuloCentro)}: ${esc(valorCentro)}">
        <div class="donut-centro">
          <span class="donut-valor">${valorCentro}</span>
          <span class="donut-label">${esc(rotuloCentro)}</span>
        </div>
      </div>
      <div class="donut-legenda">
        ${itens.map(item => `
          <div class="legenda-item"
            data-nome="${esc(item.nome)}"
            title="${esc(item.nome)}: ${esc(fmt(item.valor))} (${percentual(item.valor, total)}%)">
            <span class="legenda-cor" style="background:${item.cor}"></span>
            <span class="legenda-nome">${esc(item.nome)}</span>
            <span class="legenda-valor">${fmt(item.valor)} <span class="legenda-pct">${percentual(item.valor, total)}%</span></span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// ============================================================
//  PÁGINA DE DETALHES (aberta em uma nova guia)
// ============================================================

const ROTULOS_DETALHE = {
  evolucao: { titulo: 'Evolução mensal', icone: '📅', campo: null, vazio: '' },
  setor: { titulo: 'Setor', icone: '📂', campo: 'setor', vazio: 'Sem setor' },
  banco: { titulo: 'Banco', icone: '🏦', campo: 'banco', vazio: 'Não informado' },
  status: { titulo: 'Status', icone: '📌', campo: 'status', vazio: 'Sem status' },
  responsavel: { titulo: 'Responsável', icone: '👤', campo: 'responsavel', vazio: 'Sem responsável' },
  pendencia: { titulo: 'Pendência', icone: '📄', campo: 'id', vazio: '' },
};

let detalheAtual = null;

// Abre o detalhe em uma nova guia (aba) do navegador, levando os filtros atuais
function abrirDetalheEmNovaGuia(tipo, nome, origem) {
  const f = getFiltros();
  const mesDashboard = String(document.getElementById('filtroDashboardMes')?.value || '');
  const params = new URLSearchParams();

  params.set('d', `${tipo}:${nome ?? ''}`);
  params.set('origem', origem || 'dashboard');
  if (f.mes) params.set('mes', f.mes);
  if (f.status) params.set('status', f.status);
  if (f.setor) params.set('setor', f.setor);
  if (f.banco) params.set('banco', f.banco);
  if (f.busca) params.set('busca', f.busca);
  if (mesDashboard) params.set('dm', mesDashboard);

  // Usa a URL atual (funciona também quando o sistema é aberto via file://)
  const url = new URL(window.location.href);
  url.search = params.toString();
  url.hash = '';

  const guia = window.open(url.href, '_blank');
  if (guia) guia.focus();
  else alert('Não foi possível abrir a nova guia. Verifique o bloqueador de pop-ups do navegador.');
}

function filtrosDoDetalhe(params) {
  return {
    mes: params.get('mes') || '',
    mesDashboard: params.get('dm') || '',
    status: params.get('status') || '',
    setor: params.get('setor') || '',
    banco: params.get('banco') || '',
    busca: (params.get('busca') || '').toLowerCase().trim(),
    origem: params.get('origem') === 'tabela' ? 'tabela' : 'dashboard',
  };
}

function periodoDoDetalhe(tipo, nome, filtros) {
  if (tipo === 'evolucao') return nome;
  if (filtros.origem === 'tabela') return filtros.mes;
  return filtros.mesDashboard;
}

function categoriasDetalhe(tipo, nome, lista) {
  const rotulo = ROTULOS_DETALHE[tipo];
  if (!rotulo || !rotulo.campo) return lista;
  return lista.filter(p => (p[rotulo.campo] || rotulo.vazio) === nome);
}

// Lê ?d=tipo:nome (e os filtros) e monta a página de detalhes
function processarDetalheUrl() {
  const params = new URLSearchParams(window.location.search);
  const d = params.get('d');
  if (!d) return false;

  const partes = d.split(':');
  const tipo = (partes[0] || '').toLowerCase();
  const nome = partes.slice(1).join(':');
  if (!ROTULOS_DETALHE[tipo]) return false;

  detalheAtual = { tipo, nome, filtros: filtrosDoDetalhe(params) };
  document.body.classList.add('modo-detalhe');
  document.getElementById('viewDashboard')?.classList.remove('view-ativo');
  document.getElementById('viewPendencias')?.classList.remove('view-ativo');
  document.getElementById('viewDetalhe')?.classList.add('view-ativo');
  renderizarPaginaDetalhe();
  return true;
}

function renderizarPaginaDetalhe() {
  if (!detalheAtual) return;

  const { tipo, nome, filtros } = detalheAtual;
  const rotulo = ROTULOS_DETALHE[tipo];
  const periodo = tipo === 'pendencia' ? '' : periodoDoDetalhe(tipo, nome, filtros);

  let base;
  let lista;
  let nomeExibido;

  if (tipo === 'pendencia') {
    const registro = pendencias.find(p => p.id === nome);
    lista = registro ? [registro] : [];
    base = lista;
    nomeExibido = registro
      ? `Nº ${registro.numero || '—'} — ${registro.fornecedor || 'Sem fornecedor'}`
      : 'não encontrada';
  } else {
    base = pendencias.filter(p =>
      correspondeFiltros(p, { ...filtros, mes: '' }, true)
    );
    if (periodo) base = base.filter(p => mesAno(p.dataPagamento) === periodo);

    lista = categoriasDetalhe(tipo, nome, base);
    nomeExibido = tipo === 'evolucao' ? labelMesAno(nome) : nome;
  }

  const titulo = nomeExibido || rotulo.titulo;

  document.title = `${rotulo.titulo}: ${titulo} — Controle de Pendências`;

  const tituloEl = document.getElementById('detalheTitulo');
  if (tituloEl) tituloEl.textContent = `${rotulo.icone} ${rotulo.titulo}: ${titulo}`;

  const subtitulo = document.getElementById('detalheSubtitulo');
  if (subtitulo) {
    subtitulo.textContent = tipo === 'pendencia'
      ? 'Ficha completa da pendência selecionada.'
      : 'Detalhamento completo das pendências com os filtros aplicados no sistema.';
  }

  const periodoEl = document.getElementById('detalhePeriodo');
  if (periodoEl) {
    periodoEl.textContent = tipo === 'pendencia'
      ? 'Registro individual'
      : (periodo ? `Referência: ${labelMesAno(periodo)}` : 'Geral');
  }

  renderizarFiltrosDetalhe(tipo === 'pendencia' ? {} : filtros, periodo);
  renderizarResumoDetalhe(lista, base);
  renderizarTabelaDetalhe(lista);
}

function renderizarFiltrosDetalhe(filtros, periodo) {
  const el = document.getElementById('detalheFiltros');
  if (!el) return;

  const chips = [];
  if (periodo) chips.push(`Mês: ${labelMesAno(periodo)}`);
  if (filtros.status) chips.push(`Status: ${filtros.status}`);
  if (filtros.setor) chips.push(`Setor: ${filtros.setor}`);
  if (filtros.banco) chips.push(`Banco: ${filtros.banco}`);
  if (filtros.busca) chips.push(`Busca: “${filtros.busca}”`);

  el.innerHTML = chips.length
    ? chips.map(chip => `<span class="detalhe-chip">${esc(chip)}</span>`).join('')
    : '<span class="detalhe-chip detalhe-chip-vazio">Sem filtros adicionais</span>';
}

function renderizarResumoDetalhe(lista, base) {
  const el = document.getElementById('detalheResumo');
  if (!el) return;

  const total = lista.length;
  const pendentes = lista.filter(p => p.status !== 'Resolvido');
  const resolvidos = lista.filter(p => p.status === 'Resolvido');
  const valorTotal = somarValores(lista);
  const valorBase = somarValores(base);
  const hoje = dataHojeISO();
  const atrasadas = pendentes.filter(p => p.dataPagamento && p.dataPagamento < hoje);
  const valorAtrasado = somarValores(atrasadas);
  const aPagar = lista.filter(p => p.setor === 'A Pagar');
  const aReceber = lista.filter(p => p.setor === 'A Receber');

  el.innerHTML = [
    cardResumo(
      'total',
      'Lançamentos',
      total,
      `${pendentes.length} em aberto · ${resolvidos.length} resolvida(s)`
    ),
    cardResumo(
      'valor',
      'Valor Líquido',
      formatarMoedaStr(valorTotal),
      total ? `Ticket médio: ${formatarMoedaStr(valorTotal / total)}` : 'Sem lançamentos'
    ),
    cardResumo(
      'pendente',
      'Pendentes',
      pendentes.length,
      `${percentual(pendentes.length, total)}% dos lançamentos`
    ),
    cardResumo(
      'resolvido',
      'Resolvidas',
      resolvidos.length,
      `${percentual(resolvidos.length, total)}% dos lançamentos`
    ),
    cardResumo(
      'atraso',
      'Em atraso',
      atrasadas.length,
      `${formatarMoedaStr(valorAtrasado)} em aberto`
    ),
    cardResumo(
      'pagar',
      'A Pagar',
      formatarMoedaStr(somarValores(aPagar)),
      `${aPagar.length} lançamento(s)`
    ),
    cardResumo(
      'receber',
      'A Receber',
      formatarMoedaStr(somarValores(aReceber)),
      `${aReceber.length} lançamento(s)`
    ),
    cardResumo(
      'total',
      'Participação',
      `${percentual(valorTotal, valorBase)}%`,
      `do valor filtrado (${formatarMoedaStr(valorBase)})`
    ),
  ].join('');
}

function renderizarTabelaDetalhe(lista) {
  const corpo = document.getElementById('detalheCorpoTabela');
  const semDados = document.getElementById('detalheSemDados');
  if (!corpo || !semDados) return;

  if (!lista.length) {
    corpo.innerHTML = '';
    semDados.style.display = 'block';
    return;
  }
  semDados.style.display = 'none';

  const ordenado = [...lista].sort((a, b) => {
    const porData = (b.dataPagamento || '').localeCompare(a.dataPagamento || '');
    if (porData !== 0) return porData;
    return (Number(b.numero) || 0) - (Number(a.numero) || 0);
  });

  corpo.innerHTML = ordenado.map((p, idx) => `
    <tr>
      <td><span class="num">${p.numero || idx + 1}</span></td>
      <td><span class="nota">${texto(p.numeroNota)}</span></td>
      <td><span class="nota">${texto(p.af)}</span></td>
      <td><span class="fornecedor-nome">${texto(p.fornecedor)}</span></td>
      <td><span class="data">${formatarData(p.dataPagamento)}</span></td>
      <td><span class="valor original">${formatarMoedaStr(p.valorOriginal)}</span></td>
      <td><span class="valor liquido">${formatarMoedaStr(p.valorLiquido)}</span></td>
      <td><span class="motivo">${texto(p.motivoPendencia)}</span></td>
      <td>${badgeSetorHTML(p)}</td>
      <td>${texto(p.responsavel)}</td>
      <td>${badgeBancoHTML(p)}</td>
      <td>${badgeStatusHTML(p)}</td>
    </tr>
  `).join('');
}

// ---------- Top fornecedores por valor devolvido ----------
function renderizarTopFornecedores(lista) {
  const el = document.getElementById('graficoFornecedores');
  if (!el) return;

  const mapa = new Map();
  lista.forEach(p => {
    const nome = p.fornecedor || 'Sem fornecedor';
    const atual = mapa.get(nome) || { nome, valor: 0, quantidade: 0 };
    atual.valor += valorDaPendencia(p);
    atual.quantidade += 1;
    mapa.set(nome, atual);
  });

  const itens = Array.from(mapa.values())
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 5);

  if (!itens.length) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  const maximo = Math.max(...itens.map(i => i.valor), 0);

  el.innerHTML = `
    <div class="bancos-lista">
      ${itens.map(item => `
        <div class="banco-item">
          <div class="banco-topo">
            <span class="banco-nome">🏢 ${esc(item.nome)}</span>
            <span class="banco-valor">${formatarMoedaStr(item.valor)}</span>
          </div>
          <div class="banco-trilha">
            <div class="banco-barra" style="width:${maximo ? Math.max((item.valor / maximo) * 100, 2) : 0}%"></div>
          </div>
          <div class="banco-rodape">${item.quantidade} pendência(s)</div>
        </div>
      `).join('')}
    </div>
  `;
}

// ---------- Pendências do mês: pendentes x resolvidas (pizza) ----------
function renderizarStatusMes() {
  const el = document.getElementById('graficoStatus');
  if (!el) return;

  // Mês vigente: o mês escolhido no topo do dashboard; em "Geral",
  // o mês mais recente que tem pendências
  const mesDashboard = String(document.getElementById('filtroDashboardMes')?.value || '');
  let mes = mesDashboard;
  if (!mes) {
    const meses = Array.from(new Set(
      pendencias.map(p => mesAno(p.dataPagamento)).filter(Boolean)
    )).sort().reverse();
    mes = meses[0] || dataHojeISO().slice(0, 7);
  }

  const doMes = pendencias.filter(p => mesAno(p.dataPagamento) === mes);
  const resolvidas = doMes.filter(p => p.status === 'Resolvido').length;
  const pendentes = doMes.length - resolvidas;

  const sub = document.getElementById('statusMesSub');
  if (sub) {
    sub.textContent = doMes.length
      ? `${labelMesAno(mes)} · ${doMes.length} pendência(s)`
      : `Sem pendências em ${labelMesAno(mes)}`;
  }

  el.innerHTML = donutHTML(
    [
      { nome: 'Pendentes', valor: pendentes, cor: '#f59e0b' },
      { nome: 'Resolvidas', valor: resolvidas, cor: '#22c55e' },
    ],
    'PENDÊNCIAS',
    String(doMes.length),
    v => String(v)
  );
}

// ---------- Taxa de devolução (rosca) ----------
function renderizarTaxaDevolucao(pago, devolvido) {  const el = document.getElementById('graficoTaxa');
  if (!el) return;

  if (!pago) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  const taxa = percentual(devolvido, pago);
  const itens = [
    { nome: 'Pendências', valor: devolvido, cor: '#f59e0b' },
    { nome: 'Pago', valor: Math.max(pago - devolvido, 0), cor: '#ea580c' },
  ];

  el.innerHTML = donutHTML(itens, 'PENDÊNCIAS', `${taxa}%`, formatarMoedaCurta);
}

// ---------- Devoluções por banco ----------
function renderizarDevolucoesPorBanco(lista) {
  const el = document.getElementById('graficoBanco');
  if (!el) return;

  const mapa = new Map();
  lista.forEach(p => {
    const nome = p.banco || 'Não informado';
    const atual = mapa.get(nome) || { nome, valor: 0, quantidade: 0 };
    atual.valor += valorDaPendencia(p);
    atual.quantidade += 1;
    mapa.set(nome, atual);
  });

  const itens = Array.from(mapa.values()).sort((a, b) => b.valor - a.valor).slice(0, 6);
  if (!itens.length) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  const maximo = Math.max(...itens.map(i => i.valor), 0);
  const total = itens.reduce((s, i) => s + i.valor, 0);

  el.innerHTML = `
    <div class="bancos-lista">
      ${itens.map(item => `
        <div class="banco-item" data-nome="${esc(item.nome)}">
          <div class="banco-topo">
            <span class="banco-nome">🏦 ${esc(item.nome)}</span>
            <span class="banco-valor">${formatarMoedaStr(item.valor)}</span>
          </div>
          <div class="banco-trilha">
            <div class="banco-barra" style="width:${maximo ? Math.max((item.valor / maximo) * 100, 2) : 0}%"></div>
          </div>
          <div class="banco-rodape">
            ${item.quantidade} pendência(s) · ${percentual(item.valor, total)}% do total
          </div>
        </div>
      `).join('')}
    </div>
  `;

  el.onclick = (e) => {
    const itemEl = e.target.closest('.banco-item');
    if (!itemEl) return;
    abrirDetalheEmNovaGuia('banco', itemEl.dataset.nome, 'dashboard');
  };
}

// ---------- Últimas devoluções ----------
function renderizarUltimasDevolucoes(lista) {
  const el = document.getElementById('listaUltimas');
  if (!el) return;

  const ultimas = lista
    .sort((a, b) => String(b.dataPagamento || '').localeCompare(String(a.dataPagamento || '')))
    .slice(0, 5);

  if (!ultimas.length) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  el.innerHTML = `
    <div class="ultimas-lista">
      ${ultimas.map(p => `
        <button type="button" class="ultima-item" data-id="${esc(p.id)}">
          <span class="ultima-info">
            <span class="ultima-nome">${esc(p.fornecedor || 'Sem fornecedor')}</span>
            <span class="ultima-meta">${p.dataPagamento ? esc(formatarData(p.dataPagamento)) : '—'}${p.banco ? ' · ' + esc(p.banco) : ''}</span>
          </span>
          <span class="ultima-valor">${formatarMoedaStr(valorDaPendencia(p))}</span>
        </button>
      `).join('')}
    </div>
  `;

  el.onclick = (e) => {
    const itemEl = e.target.closest('.ultima-item');
    if (!itemEl) return;
    abrirDetalheEmNovaGuia('pendencia', itemEl.dataset.id, 'dashboard');
  };
}

// ---------- Ranking de responsáveis (dashboard) ----------
function renderizarDevolucoesPorFilial(lista) {
  const el = document.getElementById('graficoFilial');
  if (!el) return;

  const mapa = new Map();
  lista.forEach(p => {
    const nome = p.responsavel || 'Sem responsável';
    const atual = mapa.get(nome) || { nome, valor: 0, quantidade: 0, abertas: 0 };
    atual.valor += valorDaPendencia(p);
    atual.quantidade += 1;
    if (p.status !== 'Resolvido') atual.abertas += 1;
    mapa.set(nome, atual);
  });

  // Ranking completo: todos os responsáveis, do maior valor de pendência para o menor
  const itens = Array.from(mapa.values()).sort((a, b) => {
    if (b.valor !== a.valor) return b.valor - a.valor;
    return b.quantidade - a.quantidade;
  });

  if (!itens.length) {
    el.innerHTML = '<div class="grafico-vazio">Sem dados no período.</div>';
    return;
  }

  const maximo = Math.max(...itens.map(i => i.valor), 0);
  const total = itens.reduce((s, i) => s + i.valor, 0);

  el.innerHTML = `
    <div class="bancos-lista">
      ${itens.map((item, idx) => `
        <div class="banco-item item-responsavel" data-nome="${esc(item.nome)}"
          role="button" tabindex="0"
          title="Clique para ver todas as pendências de ${esc(item.nome)}">
          <div class="banco-topo">
            <span class="banco-nome"><span class="rank-numero">${idx + 1}º</span> 👤 ${esc(item.nome)}</span>
            <span class="banco-valor">${formatarMoedaStr(item.valor)}</span>
          </div>
          <div class="banco-trilha">
            <div class="banco-barra" style="width:${maximo ? Math.max((item.valor / maximo) * 100, 2) : 0}%"></div>
          </div>
          <div class="banco-rodape">
            ${item.quantidade} pendência(s) · ${item.abertas} em aberto · ${percentual(item.valor, total)}% do total
          </div>
        </div>
      `).join('')}
    </div>
    <div class="rank-dica">👆 Clique no nome para ver as pendências do responsável</div>
  `;

  el.onclick = (e) => {
    const itemEl = e.target.closest('.item-responsavel');
    if (!itemEl) return;
    abrirPendenciasDoResponsavel(itemEl.dataset.nome);
  };
  el.onkeydown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const itemEl = e.target.closest('.item-responsavel');
    if (!itemEl) return;
    e.preventDefault();
    abrirPendenciasDoResponsavel(itemEl.dataset.nome);
  };
}

// ---------- Modal: pendências de um responsável ----------
function abrirPendenciasDoResponsavel(nome) {
  const responsavel = String(nome || 'Sem responsável');
  const lista = pendencias
    .filter(p => (p.responsavel || 'Sem responsável') === responsavel)
    .sort((a, b) => {
      const porData = (b.dataPagamento || '').localeCompare(a.dataPagamento || '');
      if (porData !== 0) return porData;
      return (Number(b.numero) || 0) - (Number(a.numero) || 0);
    });

  const valorPendencias = lista.reduce((s, p) => s + valorDaPendencia(p), 0);
  const abertas = lista.filter(p => p.status !== 'Resolvido').length;
  const resolvidas = lista.length - abertas;

  const titulo = document.getElementById('modalResponsavelTitulo');
  const sub = document.getElementById('modalResponsavelSub');
  if (titulo) titulo.textContent = `👤 ${responsavel}`;
  if (sub) sub.textContent = `${lista.length} pendência(s) · atualizado agora`;

  const resumo = document.getElementById('modalResponsavelResumo');
  if (resumo) {
    resumo.innerHTML = [
      kpiCard('total', 'Total de pendências', '📋', String(lista.length), 'Registros do responsável'),
      kpiCard('abertas', 'Em aberto', '⏳', String(abertas), 'Ainda não resolvidas'),
      kpiCard('resolvidas', 'Resolvidas', '✅', String(resolvidas), 'Já concluídas'),
      kpiCard('valor', 'Valor das pendências', '🔄', formatarMoedaStr(valorPendencias), 'Valor total das pendências'),
    ].join('');
  }

  const corpo = document.getElementById('modalResponsavelLista');
  if (corpo) {
    if (!lista.length) {
      corpo.innerHTML = '<tr><td colspan="7" class="vazio-modal">Nenhuma pendência encontrada para este responsável.</td></tr>';
    } else {
      corpo.innerHTML = lista.map((p, idx) => `
        <tr>
          <td><span class="num">${p.numero || idx + 1}</span></td>
          <td><span class="nota">${texto(p.numeroNota)}</span></td>
          <td><span class="fornecedor-nome">${texto(p.fornecedor)}</span></td>
          <td><span class="data">${formatarData(p.dataPagamento)}</span></td>
          <td><span class="valor original">${formatarMoedaStr(p.valorOriginal)}</span></td>
          <td><span class="valor ${valorDaPendencia(p) > 0 ? 'valor-pendencia' : ''}">${formatarMoedaStr(valorDaPendencia(p))}</span></td>
          <td>${badgeStatusHTML(p)}</td>
        </tr>
      `).join('');
    }
  }

  document.getElementById('modalResponsavel')?.classList.add('aberto');
}

function fecharModalResponsavel() {
  document.getElementById('modalResponsavel')?.classList.remove('aberto');
}

function fecharModalResponsavelOverlay(e) {
  if (e.target.id === 'modalResponsavel') fecharModalResponsavel();
}

function renderizarTabela() {
  const lista = filtrar(pendencias);
  const corpo = document.getElementById('corpoTabela');
  const semDados = document.getElementById('semDados');

  // Seleção múltipla: somente o administrador vê a coluna de marcar
  const admin = ehAdminApp();
  const thSelecao = document.getElementById('thSelecao');
  if (thSelecao) thSelecao.hidden = !admin;
  if (!admin) pendenciasSelecionadas.clear();

  // Remove da seleção itens que não estão mais visíveis na lista
  const visiveis = new Set(lista.map(p => p.id));
  [...pendenciasSelecionadas].forEach(id => {
    if (!visiveis.has(id)) pendenciasSelecionadas.delete(id);
  });

  if (!lista.length) {
    corpo.innerHTML = '';
    semDados.style.display = 'block';
    atualizarBarraMassa();
    return;
  }
  semDados.style.display = 'none';

  // Ordenar por data de pagamento (mais recente primeiro)
  const ordenado = [...lista].sort((a, b) => {
    const porData = (b.dataPagamento || '').localeCompare(a.dataPagamento || '');
    if (porData !== 0) return porData;
    return (Number(b.numero) || 0) - (Number(a.numero) || 0);
  });

  corpo.innerHTML = ordenado.map((p, idx) => {
    const somenteLeitura = somenteLeituraAtiva();
    const idSeg = esc(p.id);
    const btnResolver = !somenteLeitura && p.status !== 'Resolvido'
      ? `<button type="button" class="btn-success-sm" onclick="resolverPendencia('${idSeg}')" title="Marcar como resolvido" aria-label="Marcar como resolvido">✓</button>`
      : '';
    const acoes = somenteLeitura
      ? '<span class="somente-leitura-txt" title="Acesso somente leitura">👁 leitura</span>'
      : `
            ${btnResolver}
            <button type="button" class="btn-edit" onclick="editarPendencia('${idSeg}')" title="Editar" aria-label="Editar pendência">✏</button>
            <button type="button" class="btn-del" onclick="excluirPendencia('${idSeg}')" title="Excluir" aria-label="Excluir pendência">🗑</button>
          `;

    const marcaSelecao = admin
      ? `<td class="col-selecao">
          <input type="checkbox" data-id="${esc(p.id)}"
            ${pendenciasSelecionadas.has(p.id) ? 'checked' : ''}
            aria-label="Selecionar pendência ${p.numero || idx + 1}"
            onchange="alternarSelecao(this.dataset.id, this.checked)" />
        </td>`
      : '';

    return `
      <tr data-id="${esc(p.id)}">
        ${marcaSelecao}
        <td><span class="num">${p.numero || idx + 1}</span></td>
        <td><span class="nota">${texto(p.numeroNota)}</span></td>
        <td><span class="nota">${texto(p.af)}</span></td>
        <td><span class="fornecedor-nome">${texto(p.fornecedor)}</span></td>
        <td><span class="data">${formatarData(p.dataPagamento)}</span></td>
        <td><span class="valor original">${formatarMoedaStr(p.valorOriginal)}</span></td>
        <td><span class="valor liquido">${formatarMoedaStr(p.valorLiquido)}</span></td>
        <td title="${esc(p.motivoPendencia)}">${esc(truncar(p.motivoPendencia, 40))}</td>
        <td>${badgeSetorHTML(p)}</td>
        <td data-responsavel="${esc(p.responsavel || 'Sem responsável')}">${texto(p.responsavel)}</td>
        <td>${badgeBancoHTML(p)}</td>
        <td>${badgeStatusHTML(p)}</td>
        <td>
          <div class="acoes">
            ${acoes}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  atualizarBarraMassa();
}

// ============================================================
//  SELEÇÃO MÚLTIPLA — EXCLUSIVO DO ADMINISTRADOR
//  Marcar várias pendências de uma vez para editar ou excluir
// ============================================================

const pendenciasSelecionadas = new Set();

function ehAdminApp() {
  return Boolean(
    window.Nuvem &&
    typeof window.Nuvem.ehAdmin === 'function' &&
    window.Nuvem.ehAdmin()
  );
}

function atualizarBarraMassa() {
  const barra = document.getElementById('barraMassa');
  if (!barra) return;

  const n = pendenciasSelecionadas.size;
  barra.hidden = !(ehAdminApp() && n > 0);

  const contagem = document.getElementById('massaContagem');
  if (contagem) {
    contagem.textContent = n === 1
      ? '1 pendência selecionada'
      : `${n} pendências selecionadas`;
  }
}

function atualizarCabecalhoSelecao() {
  const todas = document.getElementById('selectAll');
  if (!todas) return;

  const visiveis = filtrar(pendencias);
  const marcadas = visiveis.filter(p => pendenciasSelecionadas.has(p.id)).length;
  todas.checked = visiveis.length > 0 && marcadas === visiveis.length;
  todas.indeterminate = marcadas > 0 && marcadas < visiveis.length;
}

function alternarSelecao(id, marcado) {
  if (!ehAdminApp()) return;
  if (marcado) pendenciasSelecionadas.add(id);
  else pendenciasSelecionadas.delete(id);

  atualizarCabecalhoSelecao();
  atualizarBarraMassa();
}

function alternarTodas(marcado) {
  if (!ehAdminApp()) return;
  const visiveis = filtrar(pendencias);
  visiveis.forEach(p => {
    if (marcado) pendenciasSelecionadas.add(p.id);
    else pendenciasSelecionadas.delete(p.id);
  });
  renderizarTabela();
}

function limparSelecao() {
  pendenciasSelecionadas.clear();
  const todas = document.getElementById('selectAll');
  if (todas) { todas.checked = false; todas.indeterminate = false; }
  renderizarTabela();
}

// ---------- Excluir várias de uma vez ----------
function excluirSelecionadas() {
  if (!ehAdminApp()) {
    mostrarAvisoApp('Apenas o administrador pode excluir várias pendências de uma vez.', 'erro');
    return;
  }
  const n = pendenciasSelecionadas.size;
  if (!n) return;

  const ok = confirm(
    `Excluir ${n === 1 ? 'a pendência selecionada' : `as ${n} pendências selecionadas`}?` +
    '\n\nEssa ação não pode ser desfeita.'
  );
  if (!ok) return;

  const lista = pendencias.filter(p => !pendenciasSelecionadas.has(p.id));
  if (!salvarDados(lista)) return;

  pendenciasSelecionadas.clear();
  mostrarAvisoApp(`${n} pendência(s) excluída(s) com sucesso.`, 'ok');
  renderizar();
}

// ---------- Editar várias de uma vez ----------
function abrirEdicaoMassa() {
  if (!ehAdminApp()) {
    mostrarAvisoApp('Apenas o administrador pode editar várias pendências de uma vez.', 'erro');
    return;
  }
  if (!pendenciasSelecionadas.size) return;

  const campo = document.getElementById('massaCampo');
  if (campo) campo.value = 'responsavel';
  atualizarSugestoesMassa();
  atualizarCampoMassa();
  document.getElementById('modalEdicaoMassa')?.classList.add('aberto');
}

function fecharEdicaoMassa() {
  document.getElementById('modalEdicaoMassa')?.classList.remove('aberto');
}

function fecharEdicaoMassaOverlay(e) {
  if (e.target.id === 'modalEdicaoMassa') fecharEdicaoMassa();
}

function atualizarSugestoesMassa() {
  const dl = document.getElementById('massaSugestoes');
  if (!dl) return;

  const nomes = Array.from(new Set(
    pendencias
      .map(p => String(p.responsavel || '').trim())
      .filter(Boolean)
  )).sort((a, b) => a.localeCompare(b, 'pt-BR'));

  dl.innerHTML = nomes.map(n => `<option value="${esc(n)}"></option>`).join('');
}

function atualizarCampoMassa() {
  const campo = document.getElementById('massaCampo')?.value || 'responsavel';
  const input = document.getElementById('massaValorTexto');
  const select = document.getElementById('massaValorSelect');
  if (!input || !select) return;

  if (campo === 'responsavel') {
    input.hidden = false;
    select.hidden = true;
    input.value = '';
    input.placeholder = 'Ex: GIOVANE';
  } else {
    input.hidden = true;
    select.hidden = false;
    const grupo = campo === 'setor' ? 'setores' : campo === 'banco' ? 'bancos' : 'status';
    const valores = [...(opcoes[grupo] || []), ...valoresEmUso(grupo)];
    preencherSelect('massaValorSelect', valores, '', 'Selecione...');
  }
}

function aplicarEdicaoMassa() {
  if (!ehAdminApp()) {
    mostrarAvisoApp('Apenas o administrador pode editar várias pendências de uma vez.', 'erro');
    return;
  }

  const campo = document.getElementById('massaCampo')?.value || 'responsavel';
  const ehTexto = campo === 'responsavel';
  const valorEl = document.getElementById(ehTexto ? 'massaValorTexto' : 'massaValorSelect');
  const valor = String(valorEl?.value || '').trim();

  if (!valor) {
    mostrarAvisoApp('Informe o novo valor para aplicar nas pendências selecionadas.', 'alerta');
    return;
  }

  const n = pendenciasSelecionadas.size;
  const rotulo = { responsavel: 'Responsável', status: 'Status', setor: 'Setor', banco: 'Banco' }[campo] || campo;

  const ok = confirm(
    `Alterar ${rotulo} de ${n === 1 ? '1 pendência' : `${n} pendências`} para "${valor}"?`
  );
  if (!ok) return;

  const lista = pendencias.map(p =>
    pendenciasSelecionadas.has(p.id) ? { ...p, [campo]: valor } : p
  );
  if (!salvarDados(lista)) return;

  fecharEdicaoMassa();
  pendenciasSelecionadas.clear();
  mostrarAvisoApp(`${rotulo} atualizado em ${n} pendência(s).`, 'ok');
  renderizar();
}

function badgeStatusHTML(p) {
  if (p.status === 'Resolvido') return '<span class="badge badge-resolvido">✅ Resolvido</span>';
  if (p.status === 'Pendente') return '<span class="badge badge-pendente">⏳ Pendente</span>';
  if (p.status) return `<span class="badge badge-status">${esc(p.status)}</span>`;
  return '<span class="badge">—</span>';
}

function badgeSetorHTML(p) {
  if (!p.setor) return '<span class="badge">—</span>';
  const classe = p.setor === 'A Pagar' ? 'badge-pagar'
    : p.setor === 'A Receber' ? 'badge-receber' : 'badge-setor';
  return `<span class="badge ${classe}">${esc(p.setor)}</span>`;
}

function badgeBancoHTML(p) {
  return p.banco
    ? `<span class="badge badge-banco">🏦 ${esc(p.banco)}</span>`
    : '—';
}

// Clique em qualquer informação da tabela abre o detalhe em uma nova guia:
// - célula do responsável → detalhes da pessoa
// - demais células → ficha completa da pendência
document.getElementById('corpoTabela').addEventListener('click', e => {
  if (e.target.closest('button, a, input, select, textarea')) return;

  const linha = e.target.closest('tr[data-id]');
  if (!linha) return;

  const celulaResponsavel = e.target.closest('td[data-responsavel]');
  if (celulaResponsavel) {
    abrirDetalheEmNovaGuia('responsavel', celulaResponsavel.getAttribute('data-responsavel'), 'tabela');
    return;
  }

  abrirDetalheEmNovaGuia('pendencia', linha.getAttribute('data-id'), 'tabela');
});

// Escapa texto para uso seguro em HTML
function esc(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function texto(valor, fallback = '—') {
  const limpo = esc(valor).trim();
  return limpo || fallback;
}

function truncar(str, max) {
  const valor = String(str ?? '');
  if (!valor) return '—';
  return valor.length > max ? valor.slice(0, max) + '…' : valor;
}

// ---------- Número da Nota x AF ----------
function camposNotaAf() {
  return {
    nota: document.getElementById('numeroNota'),
    af: document.getElementById('af'),
  };
}

// Marca qual campo está com "-" automático (para não apagar o valor real do outro)
function marcarCamposAuto() {
  const { nota, af } = camposNotaAf();
  if (!nota || !af) return;

  const notaValor = nota.value.trim();
  const afValor = af.value.trim();

  nota.dataset.auto = '0';
  af.dataset.auto = '0';

  if (notaValor === '-' && afValor && afValor !== '-') nota.dataset.auto = '1';
  if (afValor === '-' && notaValor && notaValor !== '-') af.dataset.auto = '1';
}

function sincronizarNotaAf(origem) {
  const { nota, af } = camposNotaAf();
  if (!nota || !af) return;

  const campo = origem === 'af' ? af : nota;
  const outro = origem === 'af' ? nota : af;
  const valor = campo.value.trim();

  // O usuário começou a digitar/apagar um campo que estava com "-" automático
  if (campo.dataset.auto === '1' && valor !== '-') {
    campo.dataset.auto = '0';
  }

  if (valor && valor !== '-') {
    // Preencheu este campo: o outro recebe "-"
    outro.value = '-';
    outro.dataset.auto = '1';
    return;
  }

  // Apagou o próprio valor (não o "-" automático): limpa o "-" do outro
  if (!valor && campo.dataset.auto !== '1'
      && outro.dataset.auto === '1' && outro.value === '-') {
    outro.value = '';
    outro.dataset.auto = '0';
  }
}

// ---------- CRUD ----------
function abrirModal(id) {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  editandoId = id || null;
  document.getElementById('modalTitulo').textContent = id ? 'Editar Pendência' : 'Nova Pendência';
  document.getElementById('formPendencia').reset();

  if (id) {
    const p = pendencias.find(x => x.id === id);
    if (!p) { editandoId = null; return; }

    document.getElementById('numeroNota').value = p.numeroNota || '';
    document.getElementById('af').value = p.af || '';
    document.getElementById('fornecedor').value = p.fornecedor || '';
    document.getElementById('dataPagamento').value = p.dataPagamento || '';
    document.getElementById('valorOriginal').value = p.valorOriginal
      ? p.valorOriginal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';
    document.getElementById('valorLiquido').value = p.valorLiquido
      ? p.valorLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '';
    document.getElementById('motivoPendencia').value = p.motivoPendencia || '';
    document.getElementById('setor').value = p.setor || '';
    document.getElementById('responsavel').value = p.responsavel || '';
    document.getElementById('banco').value = p.banco || '';
    document.getElementById('status').value = p.status || '';
  } else {
    // Valores padrão para facilitar o cadastro
    document.getElementById('dataPagamento').value = dataHojeISO();
    document.getElementById('status').value = statusPadrao() || 'Pendente';
  }

  marcarCamposAuto();
  document.getElementById('modalOverlay').classList.add('aberto');
  setTimeout(() => document.getElementById('numeroNota').focus(), 60);
}

function fecharModal() {
  document.getElementById('modalOverlay').classList.remove('aberto');
  editandoId = null;
}

function fecharModalOverlay(e) {
  if (e.target === document.getElementById('modalOverlay')) fecharModal();
}

function salvarPendencia(e) {
  e.preventDefault();
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }

  const dados = {
    numeroNota: document.getElementById('numeroNota').value.trim(),
    af: document.getElementById('af').value.trim(),
    fornecedor: document.getElementById('fornecedor').value.trim(),
    dataPagamento: document.getElementById('dataPagamento').value,
    valorOriginal: parseMoeda(document.getElementById('valorOriginal').value),
    valorLiquido: parseMoeda(document.getElementById('valorLiquido').value),
    motivoPendencia: document.getElementById('motivoPendencia').value.trim(),
    setor: document.getElementById('setor').value,
    responsavel: document.getElementById('responsavel').value.trim(),
    banco: document.getElementById('banco').value,
    status: document.getElementById('status').value,
  };

  if (!dados.dataPagamento) {
    alert('Informe a data de pagamento.');
    document.getElementById('dataPagamento').focus();
    return;
  }

  if (!(dados.valorOriginal > 0) || !(dados.valorLiquido > 0)) {
    alert('Os valores original e líquido devem ser maiores que zero.');
    const campo = dados.valorOriginal > 0 ? 'valorLiquido' : 'valorOriginal';
    document.getElementById(campo).focus();
    return;
  }

  // Garante a regra: um campo preenchido, o outro recebe "-"
  const notaReal = dados.numeroNota && dados.numeroNota !== '-';
  const afReal = dados.af && dados.af !== '-';
  if (notaReal && !afReal) dados.af = '-';
  else if (afReal && !notaReal) dados.numeroNota = '-';
  else if (!notaReal && !afReal) { dados.numeroNota = ''; dados.af = ''; }

  // Informações repetidas são bloqueadas (nota, AF ou conteúdo idêntico)
  const duplicata = encontrarDuplicata(pendencias, dados, editandoId);

  if (duplicata) {
    const fornecedor = duplicata.pendencia.fornecedor
      ? ` (${duplicata.pendencia.fornecedor})`
      : '';
    alert(
      'Não é possível enviar informações repetidas.\n\n' +
      `Já existe uma pendência com ${duplicata.rotulo}${fornecedor}.\n` +
      'Altere a nota/AF ou edite o registro existente.'
    );
    if (duplicata.campo) {
      const campo = document.getElementById(duplicata.campo);
      if (campo) campo.focus();
    }
    return;
  }

  let lista;
  if (editandoId) {
    lista = pendencias.map(p => p.id === editandoId ? { ...p, ...dados } : p);
  } else {
    lista = [...pendencias, { id: gerarId(), numero: proximoNumero(), ...dados }];
  }

  if (!salvarDados(lista)) return;

  fecharModal();
  renderizar();
}

function editarPendencia(id) {
  abrirModal(id);
}

function excluirPendencia(id) {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  const p = pendencias.find(x => x.id === id);
  if (!p) return;

  excluindoId = id;

  const textoExclusao = document.getElementById('textoExclusao');
  if (textoExclusao) {
    let referencia = '';
    if (p.numeroNota && p.numeroNota !== '-') referencia = ` (nota ${p.numeroNota})`;
    else if (p.af && p.af !== '-') referencia = ` (AF ${p.af})`;

    textoExclusao.textContent = p.fornecedor
      ? `Deseja realmente excluir a pendência de ${p.fornecedor}${referencia}?`
      : 'Deseja realmente excluir esta pendência?';
  }

  document.getElementById('modalExclusao').classList.add('aberto');
}

function fecharModalExclusao() {
  document.getElementById('modalExclusao').classList.remove('aberto');
  excluindoId = null;
}

function fecharModalExclusaoOverlay(e) {
  if (e.target === document.getElementById('modalExclusao')) fecharModalExclusao();
}

function confirmarExclusao() {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  if (!excluindoId) return;

  const lista = pendencias.filter(p => p.id !== excluindoId);
  if (!salvarDados(lista)) return;

  fecharModalExclusao();
  renderizar();
}

function resolverPendencia(id) {
  if (somenteLeituraAtiva()) { avisarSomenteLeitura(); return; }
  const lista = pendencias.map(p =>
    p.id === id ? { ...p, status: 'Resolvido' } : p
  );
  if (!salvarDados(lista)) return;
  renderizar();
}

// ---------- Exportar CSV ----------
function csvCampo(valor) {
  let texto = valor === null || valor === undefined ? '' : String(valor);

  // Evita que o Excel interprete o conteúdo como fórmula.
  // Um "-" sozinho é apenas o marcador de campo vazio automático (nota/AF).
  if (texto !== '-' && /^[=+\-@\t\r]/.test(texto)) texto = "'" + texto;

  return '"' + texto.replace(/"/g, '""') + '"';
}

function numeroCSV(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(2).replace('.', ',') : '0,00';
}

function exportarCSV() {
  const lista = filtrar(pendencias);
  if (!lista.length) { alert('Nenhum dado para exportar com os filtros atuais.'); return; }

  const cabecalho = [
    'Nº', 'Nº Nota', 'AF', 'Fornecedor', 'Data Pagamento', 'Valor Original',
    'Valor Líquido', 'Motivo', 'Setor', 'Responsável', 'Banco', 'Status'
  ];

  const linhas = lista.map(p => [
    p.numero,
    p.numeroNota,
    p.af,
    p.fornecedor,
    formatarData(p.dataPagamento),
    numeroCSV(p.valorOriginal),
    numeroCSV(p.valorLiquido),
    p.motivoPendencia,
    p.setor,
    p.responsavel,
    p.banco,
    p.status,
  ].map(csvCampo).join(';'));

  const conteudo = '\uFEFF' + [cabecalho.map(csvCampo).join(';'), ...linhas].join('\r\n');
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  const f = getFiltros();
  const sufixo = f.mes ? `_${labelMesAno(f.mes).replace('/', '-')}` : '_todos';

  a.href = url;
  a.download = `pendencias${sufixo}.csv`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();

  // Libera a URL depois que o download iniciar
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- Importação CSV ----------
const CAMPOS_IMPORTACAO = {
  numero: 'Nº',
  numeroNota: 'Nº Nota',
  af: 'AF',
  fornecedor: 'Fornecedor',
  dataPagamento: 'Data Pagamento',
  valorOriginal: 'Valor Original',
  valorLiquido: 'Valor Líquido',
  motivoPendencia: 'Motivo',
  setor: 'Setor',
  responsavel: 'Responsável',
  banco: 'Banco',
  status: 'Status',
};

function normalizarCabecalhoImportacao(nome) {
  return String(nome ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// Detecta se o arquivo usa ";" (padrão pt-BR/Excel) ou ","
function detectarDelimitadorCSV(texto) {
  const primeiraLinha = String(texto || '').split(/\r\n|\r|\n/, 1)[0] || '';
  const pontoVirgula = (primeiraLinha.match(/;/g) || []).length;
  const virgula = (primeiraLinha.match(/,/g) || []).length;
  return virgula > pontoVirgula ? ',' : ';';
}

// Lê CSV respeitando aspas, escapes ("") e quebras de linha dentro de campos
function parseCSV(texto, delimitador) {
  const registros = [];
  let registro = [];
  let campo = '';
  let dentroAspas = false;

  for (let i = 0; i < texto.length; i++) {
    const caractere = texto[i];

    if (dentroAspas) {
      if (caractere === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          dentroAspas = false;
        }
      } else {
        campo += caractere;
      }
      continue;
    }

    if (caractere === '"') {
      dentroAspas = true;
    } else if (caractere === delimitador) {
      registro.push(campo);
      campo = '';
    } else if (caractere === '\r' || caractere === '\n') {
      if (caractere === '\r' && texto[i + 1] === '\n') i++;
      registro.push(campo);
      campo = '';
      if (registro.some(valor => String(valor).trim() !== '')) {
        registros.push(registro);
      }
      registro = [];
    } else {
      campo += caractere;
    }
  }

  registro.push(campo);
  if (registro.some(valor => String(valor).trim() !== '')) {
    registros.push(registro);
  }

  return registros;
}

function converterDataImportacao(valor) {
  const texto = String(valor ?? '').trim();
  const partes = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  if (!partes) return texto;
  const dia = partes[1].padStart(2, '0');
  const mes = partes[2].padStart(2, '0');
  return `${partes[3]}-${mes}-${dia}`;
}

function importarCSVArquivo(event) {
  if (somenteLeituraAtiva()) {
    avisarSomenteLeitura();
    if (event && event.target) event.target.value = '';
    return;
  }
  const campoArquivo = event.target;
  const arquivo = campoArquivo.files ? campoArquivo.files[0] : null;

  // Limpa o campo já aqui: permite escolher o mesmo arquivo novamente
  if (campoArquivo) campoArquivo.value = '';
  if (!arquivo) return;

  const reader = new FileReader();
  reader.onload = () => {
    const texto = String(reader.result || '').replace(/^\uFEFF/, '');
    const delimitador = detectarDelimitadorCSV(texto);
    const registros = parseCSV(texto, delimitador);

    if (registros.length < 2) {
      alert('O arquivo não contém dados para importar.');
      return;
    }

    const headers = registros[0].map(normalizarCabecalhoImportacao);
    const indiceCampos = {};
    Object.keys(CAMPOS_IMPORTACAO).forEach(campo => {
      indiceCampos[campo] = headers.findIndex(
        h => h === normalizarCabecalhoImportacao(CAMPOS_IMPORTACAO[campo])
      );
    });

    if (!Object.values(indiceCampos).some(indice => indice >= 0)) {
      alert(
        'Nenhuma coluna conhecida foi encontrada no arquivo.\n\n' +
        'Baixe o modelo em ☰ Ações → 📄 Modelo CSV e use os mesmos nomes de coluna.'
      );
      return;
    }

    let ignorados = 0;
    let duplicados = 0;
    let numeroAtual = proximoNumero();
    const novasPendencias = [];

    // Informações que já existem no sistema (nota, AF ou conteúdo completo)
    const chavesExistentes = new Set();
    pendencias.forEach(p => {
      chavesDuplicidade(p).forEach(item => chavesExistentes.add(item.chave));
    });

    registros.slice(1).forEach(valores => {
      const registro = {};
      Object.keys(CAMPOS_IMPORTACAO).forEach(campo => {
        const idx = indiceCampos[campo];
        const valor = idx >= 0 ? String(valores[idx] ?? '').trim() : '';
        if (valor) registro[campo] = valor;
      });

      const dataPagamento = converterDataImportacao(registro.dataPagamento);
      const temIdentificacao = Boolean(registro.fornecedor || registro.numeroNota || registro.af);

      // Ignora linhas vazias, sem identificação ou com data inválida
      if (!temIdentificacao || !dataISOValida(dataPagamento)) {
        ignorados += 1;
        return;
      }

      const pendencia = normalizarPendencia({
        numero: registro.numero,
        numeroNota: registro.numeroNota,
        af: registro.af,
        fornecedor: registro.fornecedor,
        dataPagamento,
        valorOriginal: registro.valorOriginal,
        valorLiquido: registro.valorLiquido,
        motivoPendencia: registro.motivoPendencia,
        setor: registro.setor,
        responsavel: registro.responsavel,
        banco: registro.banco,
        status: registro.status,
      });

      // Não importa informações repetidas (do sistema ou do próprio arquivo)
      const chaves = chavesDuplicidade(pendencia);
      if (chaves.some(item => chavesExistentes.has(item.chave))) {
        duplicados += 1;
        return;
      }
      chaves.forEach(item => chavesExistentes.add(item.chave));

      // Completa a numeração de linhas que não trouxeram a coluna "Nº"
      if (!pendencia.numero) {
        pendencia.numero = numeroAtual;
        numeroAtual += 1;
      } else if (pendencia.numero >= numeroAtual) {
        numeroAtual = pendencia.numero + 1;
      }

      novasPendencias.push(pendencia);
    });

    if (!novasPendencias.length) {
      if (duplicados) {
        alert(
          'Não é possível enviar informações repetidas.\n\n' +
          `${duplicados} linha(s) do arquivo já existem no sistema e não foram importadas.`
        );
      } else {
        alert(
          'Nenhuma pendência válida encontrada no arquivo.\n\n' +
          'Confira se cada linha tem fornecedor (ou nota/AF) e uma data de pagamento válida.'
        );
      }
      return;
    }

    if (!salvarDados(pendencias.concat(novasPendencias))) return;

    // Atualiza opções (setores, bancos, status) com valores usados nas novas pendências
    Object.keys(MAPA_LISTAS).forEach(grupo => {
      const usados = valoresEmUso(grupo).filter(
        v => v && !opcoes[grupo].some(o => o.toLowerCase() === v.toLowerCase())
      );
      if (usados.length) {
        opcoes[grupo] = [...opcoes[grupo], ...usados.map(v => normalizarValorOpcao(grupo, v))];
        salvarOpcoes();
      }
    });

    atualizarSelectsFiltros();
    atualizarSelectsModal();
    renderizarListaOpcoes();
    renderizar();

    const detalheIgnorados = ignorados
      ? ` ${ignorados} linha(s) inválida(s) ou vazia(s) foram ignoradas.`
      : '';
    const detalheDuplicados = duplicados
      ? ` ${duplicados} linha(s) repetida(s) não foram importadas (informações repetidas não são permitidas).`
      : '';
    alert(
      `${novasPendencias.length} pendência(ões) importada(s) com sucesso!` +
      `${detalheIgnorados}${detalheDuplicados}`
    );
  };

  reader.onerror = () => {
    alert('Não foi possível ler o arquivo CSV. Tente salvá-lo novamente e importar de novo.');
  };

  reader.readAsText(arquivo, 'UTF-8');
}

// ---------- Navegação Dashboard / Pendências ----------
function selecionarAba(id) {
  const viewDashboard = document.getElementById('viewDashboard');
  const viewPendencias = document.getElementById('viewPendencias');
  const btnDashboard = document.getElementById('btnNavDashboard');
  const btnPendencias = document.getElementById('btnNavPendencias');

  const ativoDashboard = id === 'dashboard';
  const ativoPendencias = id === 'pendencias';

  if (viewDashboard) {
    viewDashboard.classList.toggle('view-ativo', ativoDashboard);
  }
  if (viewPendencias) {
    viewPendencias.classList.toggle('view-ativo', ativoPendencias);
  }
  if (btnDashboard) {
    btnDashboard.classList.toggle('ativo', ativoDashboard);
  }
  if (btnPendencias) {
    btnPendencias.classList.toggle('ativo', ativoPendencias);
  }

  // Redesenha o gráfico com a largura correta quando o Dashboard volta a ficar visível
  if (ativoDashboard) {
    requestAnimationFrame(() => renderizarGraficoDevolucoes());
  }
}

// ---------- Tema claro / escuro ----------
const CHAVE_TEMA = 'pendencias_tema_v1';

function aplicarTema() {
  const tema = localStorage.getItem(CHAVE_TEMA) === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', tema);

  const btnTema = document.getElementById('btnTema');
  if (btnTema) btnTema.textContent = tema === 'dark' ? '☀️ Claro' : '🌙 Escuro';
}

function alternarTema() {
  const tema = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  localStorage.setItem(CHAVE_TEMA, tema);
  aplicarTema();
}

// ---------- Menu de ações do cabeçalho ----------
function alternarMenuAcoes(evento) {
  if (evento) evento.stopPropagation();

  const menu = document.getElementById('menuAcoesLista');
  const botao = document.getElementById('btnMenuAcoes');
  if (!menu || !botao) return;

  if (menu.hasAttribute('hidden')) {
    menu.removeAttribute('hidden');
    botao.setAttribute('aria-expanded', 'true');
    posicionarMenuAcoes();
    const primeiro = menu.querySelector('.menu-acao');
    if (primeiro) primeiro.focus();
  } else {
    fecharMenuAcoes();
  }
}

// Mantém o menu dentro da tela mesmo quando o botão está encostado na borda
function posicionarMenuAcoes() {
  const menu = document.getElementById('menuAcoesLista');
  const botao = document.getElementById('btnMenuAcoes');
  if (!menu || !botao || !menu.offsetParent) return;

  const margem = 12;
  const br = botao.getBoundingClientRect();
  const largura = menu.offsetWidth;
  const pai = menu.offsetParent.getBoundingClientRect();
  const esquerda = Math.min(
    Math.max(br.right - largura, margem),
    window.innerWidth - largura - margem
  );

  menu.style.right = 'auto';
  menu.style.left = `${Math.round(esquerda - pai.left)}px`;
}

function fecharMenuAcoes(devolverFoco) {
  const menu = document.getElementById('menuAcoesLista');
  const botao = document.getElementById('btnMenuAcoes');
  if (!menu || !botao || menu.hasAttribute('hidden')) return;

  menu.setAttribute('hidden', '');
  botao.setAttribute('aria-expanded', 'false');
  if (devolverFoco) botao.focus();
}

document.addEventListener('click', evento => {
  const menu = document.getElementById('menuAcoesLista');
  const botao = document.getElementById('btnMenuAcoes');
  if (!menu || !botao || menu.hasAttribute('hidden')) return;
  if (menu.contains(evento.target) || botao.contains(evento.target)) return;
  fecharMenuAcoes();
});

window.addEventListener('resize', () => fecharMenuAcoes());

// ---------- Tecla ESC fecha modais ----------
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const menu = document.getElementById('menuAcoesLista');
    if (menu && !menu.hasAttribute('hidden')) {
      fecharMenuAcoes(true);
    }
    fecharModal();
    fecharModalExclusao();
    fecharModalOpcoes();
  }
});

// ---------- Redesenha o gráfico ao redimensionar a janela ----------
let temporizadorGraficoEvolucao = null;

window.addEventListener('resize', () => {
  clearTimeout(temporizadorGraficoEvolucao);
  temporizadorGraficoEvolucao = setTimeout(() => {
    const el = document.getElementById('graficoEvolucao');
    if (el && el.offsetParent !== null) renderizarGraficoDevolucoes();
  }, 150);
});

// ---------- Init ----------
aplicarTema();
atualizarSelectsFiltros();
atualizarSelectsModal();
renderizarListaOpcoes();
selecionarAba('dashboard');
renderizar();
processarDetalheUrl();

// Informa quando registros repetidos foram limpos automaticamente ao abrir
if (duplicatasRemovidasNaCarga > 0) {
  setTimeout(() => {
    mostrarAvisoApp(
      `${duplicatasRemovidasNaCarga} informação(ões) duplicada(s) foi(ram) removida(s) automaticamente. ` +
      'O sistema não permite informações repetidas.',
      'alerta'
    );
  }, 500);
}
