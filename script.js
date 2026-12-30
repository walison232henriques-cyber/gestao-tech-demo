const SUPABASE_URL = "https://epyhemdepzktbrzlfjfs.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_OkvSzdTDsZBcND1SOdXVgQ_sczby2kT";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let usuarioAtual = null;
let perfilAtual = null;
let operadorAtual = null;
try { operadorAtual = JSON.parse(sessionStorage.getItem("operadorCaixa") || "null"); } catch (e) { operadorAtual = null; }
let produtosCache = [];
let clientesCache = [];
let carrinho = [];
let carrinhoDelivery = [];
let clienteSelecionado = null;
let formaPagamento = "dinheiro";
let formaPagamentoDelivery = "dinheiro";
let periodoFluxo = "hoje";
let diasGrafico = 7;
let graficoAtual = null;
let mostrarSoEstoqueBaixo = false;
let importacaoPendente = { novos: [], entradas: [] };
let selecionados = new Set();
let ultimaVenda = null;
let listaVisivel = [];

const telaLogin = document.getElementById("tela-login");
const app = document.getElementById("app");
const mensagem = document.getElementById("mensagem");

function formatarReal(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function formatarDataHora(iso) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function nomeComMarca(p) {
  return p.marca ? `${p.nome} (${p.marca})` : p.nome;
}

/* LOGIN */
function nomeOperador() {
  if (perfilAtual && perfilAtual.cargo === "caixa" && operadorAtual) return operadorAtual.nome;
  return perfilAtual ? perfilAtual.nome : null;
}
function atualizarNomeUsuario() {
  const caixa = perfilAtual && perfilAtual.cargo === "caixa";
  document.getElementById("nome-usuario").textContent = caixa
    ? (operadorAtual ? `${operadorAtual.nome} (Caixa ${operadorAtual.numero})` : "Caixa")
    : (perfilAtual ? `${perfilAtual.nome} (financeiro)` : usuarioAtual.email);
  document.getElementById("btn-trocar-caixa").hidden = !caixa;
}
function aplicarPermissoes() {
  const caixa = perfilAtual && perfilAtual.cargo === "caixa";
  document.body.classList.toggle("perfil-caixa", !!caixa);
  document.querySelectorAll('.menu button[data-tela="fluxo"], .menu button[data-tela="relatorios"]')
    .forEach((b) => { b.hidden = !!caixa; });
  document.querySelectorAll(".somente-financeiro")
    .forEach((el) => { el.hidden = !!caixa; });
}
function escolherOperador(nome, numero) {
  operadorAtual = { nome: nome, numero: numero };
  sessionStorage.setItem("operadorCaixa", JSON.stringify(operadorAtual));
  document.getElementById("modal-caixa").hidden = true;
  atualizarNomeUsuario();
  mostrarTela("caixa");
}
document.querySelectorAll(".btn-operador").forEach((b) =>
  b.addEventListener("click", () => escolherOperador(b.dataset.operador, b.dataset.numero)));
document.getElementById("btn-trocar-caixa").addEventListener("click", () => {
  document.getElementById("modal-caixa").hidden = false;
});
async function entrarNoSistema(usuario) {
  usuarioAtual = usuario;
  const { data: perfil } = await supabaseClient
    .from("perfis").select("nome, cargo").eq("id", usuario.id).single();
  perfilAtual = perfil || null;
  telaLogin.hidden = true;
  app.hidden = false;
  aplicarPermissoes();
  atualizarNomeUsuario();
  if (perfilAtual && perfilAtual.cargo === "caixa" && !operadorAtual) {
    document.getElementById("modal-caixa").hidden = false;
  }
  mostrarTela("caixa");
  carregarProdutos();
  carregarClientes();
}
document.getElementById("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  mensagem.textContent = "";
  const cartaoLogin = document.getElementById("tela-login");
  const botaoEntrar = document.getElementById("btn-entrar");
  cartaoLogin.classList.remove("entrando");
  void cartaoLogin.offsetWidth;
  cartaoLogin.classList.add("entrando");
  botaoEntrar.classList.add("carregando");
  botaoEntrar.disabled = true;
  const pararAnimacao = () => {
    cartaoLogin.classList.remove("entrando");
    botaoEntrar.classList.remove("carregando");
    botaoEntrar.disabled = false;
  };
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: document.getElementById("email").value.trim(),
    password: document.getElementById("senha").value
  });
  if (error) { pararAnimacao(); mensagem.textContent = "E-mail ou senha incorretos."; return; }
  setTimeout(() => { pararAnimacao(); entrarNoSistema(data.user); }, 1500);
});
document.getElementById("btn-sair").addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  operadorAtual = null;
  sessionStorage.removeItem("operadorCaixa");
  document.getElementById("modal-caixa").hidden = true;
  app.hidden = true; telaLogin.hidden = false;
});
supabaseClient.auth.getSession().then(({ data }) => {
  if (data.session) entrarNoSistema(data.session.user);
});

/* MENU */
function mostrarTela(nome) {
  if (perfilAtual && perfilAtual.cargo === "caixa" && (nome === "fluxo" || nome === "relatorios")) nome = "caixa";
  ["caixa", "delivery", "produtos", "fechamento", "fluxo", "relatorios"].forEach((t) => {
    document.getElementById("tela-" + t).hidden = t !== nome;
  });
  document.querySelectorAll(".menu button[data-tela]").forEach((b) =>
    b.classList.toggle("ativo", b.dataset.tela === nome));
  if (nome === "caixa") {
    verificarFechamentoPendente().then((pendente) => {
      if (pendente) {
        alert("⚠️ Você tem um fechamento de caixa pendente de dia anterior.\nFeche o caixa para liberar as vendas de hoje.");
        mostrarTela("fechamento");
      }
    });
    document.getElementById("busca-caixa").focus(); carregarHistorico();
  }
  if (nome === "delivery") carregarPendentes();
  if (nome === "fechamento") carregarFechamento();
  if (nome === "fluxo") carregarFluxo();
  if (nome === "relatorios") carregarGrafico();
}
document.querySelectorAll(".menu button[data-tela]").forEach((b) =>
  b.addEventListener("click", () => mostrarTela(b.dataset.tela)));

/* PRODUTOS */
async function carregarProdutos() {
  const { data: produtos, error } = await supabaseClient
    .from("produtos").select("*").eq("ativo", true).order("nome").range(0, 4999);
  if (error) { console.error(error); return; }
  const { data: movimentos } = await supabaseClient
    .from("movimentacoes_estoque").select("produto_id, quantidade").range(0, 9999);
  const estoque = {};
  (movimentos || []).forEach((m) => { estoque[m.produto_id] = (estoque[m.produto_id] || 0) + m.quantidade; });
  produtosCache = (produtos || []).map((p) => ({ ...p, estoque: estoque[p.id] || 0 }));
  desenharProdutos();
  desenharResultadosCaixa();
  desenharResultadosDelivery();
}
function combinaBusca(p, termo) {
  return p.nome.toLowerCase().includes(termo) ||
    (p.marca || "").toLowerCase().includes(termo) ||
    (p.codigo_barras || "").includes(termo);
}
function atualizarResumoSelecao() {
  const caixa = document.getElementById("resumo-selecao");
  const escolhidos = produtosCache.filter((p) => selecionados.has(p.id));
  if (escolhidos.length === 0) { caixa.hidden = true; return; }
  const totalEstoque = escolhidos.reduce((s, p) => s + p.estoque, 0);
  const totalValor = escolhidos.reduce((s, p) => s + p.estoque * Number(p.preco_venda), 0);
  caixa.hidden = false;
  caixa.innerHTML =
    `<span>☑️ <strong>${escolhidos.length}</strong> produto(s) selecionado(s) — ` +
    `estoque somado: <strong>${totalEstoque} unidades</strong> ` +
    `(${formatarReal(totalValor)} em mercadoria)</span>` +
    `<button type="button" id="btn-limpar-selecao">Limpar seleção</button>`;
  document.getElementById("btn-limpar-selecao").addEventListener("click", () => {
    selecionados.clear();
    desenharProdutos();
  });
}
function desenharProdutos() {
  const termo = document.getElementById("busca").value.trim().toLowerCase();
  let lista = produtosCache.filter((p) =>
    combinaBusca(p, termo) &&
    (!mostrarSoEstoqueBaixo || p.estoque <= p.estoque_minimo));

  const acabando = produtosCache.filter((p) => p.estoque <= p.estoque_minimo).length;
  const btnBaixo = document.getElementById("btn-estoque-baixo");
  btnBaixo.textContent = mostrarSoEstoqueBaixo
    ? "📦 Mostrar todos os produtos"
    : `⚠️ Estoque acabando (${acabando})`;
  btnBaixo.classList.toggle("ativo", mostrarSoEstoqueBaixo);

  if (mostrarSoEstoqueBaixo) {
    lista = [...lista].sort((a, b) =>
      a.nome.localeCompare(b.nome) ||
      (a.marca || "").localeCompare(b.marca || ""));
  }
  listaVisivel = lista.slice(0, 200);

  const corpo = document.getElementById("lista-produtos");
  corpo.innerHTML = "";
  document.getElementById("sem-produtos").hidden = lista.length > 0;
  listaVisivel.forEach((p) => {
    const linha = document.createElement("tr");
    const baixo = p.estoque <= p.estoque_minimo;
    if (selecionados.has(p.id)) linha.classList.add("selecionada");
    linha.innerHTML = `<td><input type="checkbox" ${selecionados.has(p.id) ? "checked" : ""}></td>
      <td><strong></strong></td><td></td><td></td><td></td>
      <td class="coluna-custo">${formatarReal(p.preco_custo)}</td><td>${formatarReal(p.preco_venda)}</td>
      <td class="${baixo ? "estoque-baixo" : ""}">${p.estoque}${baixo ? " ⚠️" : ""}</td>
      <td><button class="btn-entrada" type="button">➕ Entrada</button>${perfilAtual && perfilAtual.cargo === "caixa" ? "" : '<button class="btn-inativar" type="button">Inativar</button>'}</td>`;
    linha.children[1].querySelector("strong").textContent = p.nome;
    linha.children[2].textContent = p.marca || "—";
    linha.children[3].textContent = p.codigo_barras || "—";
    linha.children[4].textContent = p.categoria || "—";
    linha.querySelector('input[type="checkbox"]').addEventListener("change", (e) => {
      if (e.target.checked) selecionados.add(p.id);
      else selecionados.delete(p.id);
      linha.classList.toggle("selecionada", e.target.checked);
      atualizarResumoSelecao();
    });
    linha.querySelector(".btn-entrada").addEventListener("click", () => entradaEstoque(p));
    const btnInativar = linha.querySelector(".btn-inativar");
    if (btnInativar) btnInativar.addEventListener("click", () => inativarProduto(p));
    corpo.appendChild(linha);
  });
  if (lista.length > 200) {
    const linha = document.createElement("tr");
    linha.innerHTML = `<td colspan="9" class="vazio">Mostrando os primeiros 200 de ${lista.length}. Use a busca pra achar o produto.</td>`;
    corpo.appendChild(linha);
  }
  const caixaTodos = document.getElementById("selecionar-todos");
  caixaTodos.checked = listaVisivel.length > 0 &&
    listaVisivel.every((p) => selecionados.has(p.id));
  atualizarResumoSelecao();
}
document.getElementById("selecionar-todos").addEventListener("change", (e) => {
  listaVisivel.forEach((p) => {
    if (e.target.checked) selecionados.add(p.id);
    else selecionados.delete(p.id);
  });
  desenharProdutos();
});
document.getElementById("busca").addEventListener("input", desenharProdutos);
document.getElementById("btn-estoque-baixo").addEventListener("click", () => {
  mostrarSoEstoqueBaixo = !mostrarSoEstoqueBaixo;
  desenharProdutos();
});
async function entradaEstoque(produto) {
  const resposta = prompt(
    `Chegou mercadoria de "${nomeComMarca(produto)}"?\nEstoque atual: ${produto.estoque}\n\nQuantas unidades chegaram?`
  );
  if (resposta === null) return;
  const quantidade = parseInt(resposta);
  if (!quantidade || quantidade <= 0) { alert("Digite um número maior que zero."); return; }
  const { error } = await supabaseClient.from("movimentacoes_estoque").insert({
    produto_id: produto.id, tipo: "entrada", quantidade: quantidade,
    motivo: "Entrada de mercadoria", usuario_id: usuarioAtual.id, operador: nomeOperador()
  });
  if (error) { alert("Não consegui registrar a entrada."); return; }
  alert(`Pronto! Estoque de "${nomeComMarca(produto)}": ${produto.estoque} + ${quantidade} = ${produto.estoque + quantidade} ✅`);
  carregarProdutos();
}
async function inativarProduto(produto) {
  if (!confirm(`Inativar "${nomeComMarca(produto)}"? Ele sai da lista, mas o histórico fica guardado.`)) return;
  const { error } = await supabaseClient.from("produtos").update({ ativo: false }).eq("id", produto.id);
  if (error) { alert("Não consegui inativar. Só o financeiro pode fazer isso."); return; }
  selecionados.delete(produto.id);
  carregarProdutos();
}
document.getElementById("form-produto").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("msg-produto");
  msg.className = "mensagem"; msg.textContent = "";
  const novoProduto = {
    nome: document.getElementById("p-nome").value.trim(),
    marca: document.getElementById("p-marca").value.trim() || null,
    codigo_barras: document.getElementById("p-codigo").value.trim() || null,
    categoria: document.getElementById("p-categoria").value.trim() || null,
    preco_custo: parseFloat(document.getElementById("p-custo").value) || 0,
    preco_venda: parseFloat(document.getElementById("p-venda").value) || 0,
    estoque_minimo: parseInt(document.getElementById("p-minimo").value) || 0
  };
  const estoqueInicial = parseInt(document.getElementById("p-inicial").value) || 0;
  const { data: produto, error } = await supabaseClient
    .from("produtos").insert(novoProduto).select().single();
  if (error) {
    msg.textContent = error.message.includes("duplicate")
      ? "Já existe um produto com esse código de barras."
      : "Não consegui cadastrar. Só o financeiro pode cadastrar produtos.";
    return;
  }
  if (estoqueInicial > 0) {
    await supabaseClient.from("movimentacoes_estoque").insert({
      produto_id: produto.id, tipo: "entrada", quantidade: estoqueInicial,
      motivo: "Estoque inicial", usuario_id: usuarioAtual.id, operador: nomeOperador()
    });
  }
  e.target.reset();
  ["p-custo","p-venda","p-minimo","p-inicial"].forEach((id) => document.getElementById(id).value = 0);
  msg.className = "mensagem ok";
  msg.textContent = `Produto "${nomeComMarca(produto)}" cadastrado! ✅`;
  carregarProdutos();
});

/* IMPORTAÇÃO: CSV do Bling, Excel e XML da nota fiscal */
function lerCsv(texto) {
  const linhas = [];
  let linha = [], campo = "", dentroAspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentroAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; }
        else dentroAspas = false;
      } else campo += c;
    } else if (c === '"') dentroAspas = true;
    else if (c === ";") { linha.push(campo); campo = ""; }
    else if (c === "\n") { linha.push(campo); linhas.push(linha); linha = []; campo = ""; }
    else if (c !== "\r") campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}
function numeroBr(valor) {
  if (typeof valor === "number") return valor;
  const n = parseFloat(String(valor || "0").replace(/\./g, "").replace(",", "."));
  return isNaN(n) ? 0 : n;
}
function semAcento(texto) {
  return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function itensDePlanilha(linhas) {
  const cabecalho = linhas[0].map((c) => semAcento(c));
  const achar = (...nomes) => cabecalho.findIndex((c) => nomes.includes(c));
  const iNome = achar("descricao", "nome", "produto", "descricao do produto");
  const iMarca = achar("marca", "fabricante", "laboratorio");
  const iCodigo = achar("codigo", "codigo de barras", "ean", "gtin/ean", "gtin");
  const iPreco = achar("preco", "preco de venda", "valor", "preco venda");
  const iEstoque = achar("estoque", "quantidade", "qtd", "quantidade comprada");
  const iCusto = achar("preco de custo", "custo", "preco de compra", "valor unitario");
  const iMinimo = achar("estoque minimo");
  const iCategoria = achar("categoria do produto", "categoria");
  const iSituacao = achar("situacao");
  if (iNome < 0) return null;

  const itens = [];
  linhas.slice(1).forEach((l) => {
    const nome = String(l[iNome] || "").trim();
    if (!nome) return;
    if (iSituacao >= 0 && semAcento(l[iSituacao]) === "inativo") return;
    itens.push({
      nome: nome,
      marca: iMarca >= 0 ? String(l[iMarca] || "").trim() || null : null,
      codigo_barras: iCodigo >= 0 ? String(l[iCodigo] || "").trim() || null : null,
      categoria: iCategoria >= 0 ? String(l[iCategoria] || "").trim() || null : null,
      preco_venda: iPreco >= 0 ? numeroBr(l[iPreco]) : 0,
      preco_custo: iCusto >= 0 ? numeroBr(l[iCusto]) : 0,
      estoque_minimo: iMinimo >= 0 ? Math.max(Math.round(numeroBr(l[iMinimo])), 0) : 0,
      quantidade: iEstoque >= 0 ? Math.max(Math.round(numeroBr(l[iEstoque])), 0) : 0
    });
  });
  return itens;
}
function itensDeXmlNota(texto) {
  const doc = new DOMParser().parseFromString(texto, "text/xml");
  const detalhes = doc.getElementsByTagName("det");
  if (!detalhes.length) return null;
  const pegar = (elemento, tag) => {
    const achado = elemento.getElementsByTagName(tag)[0];
    return achado ? achado.textContent.trim() : "";
  };
  const itens = [];
  for (const det of detalhes) {
    const nome = pegar(det, "xProd");
    if (!nome) continue;
    const ean = pegar(det, "cEAN");
    itens.push({
      nome: nome,
      marca: null,
      codigo_barras: ean && ean !== "SEM GTIN" ? ean : null,
      categoria: null,
      preco_venda: 0,
      preco_custo: parseFloat(pegar(det, "vUnCom")) || 0,
      estoque_minimo: 0,
      quantidade: Math.round(parseFloat(pegar(det, "qCom")) || 0)
    });
  }
  return itens.length ? itens : null;
}
document.getElementById("arquivo-importacao").addEventListener("change", async (e) => {
  const arquivo = e.target.files[0];
  const msg = document.getElementById("msg-importacao");
  msg.className = "mensagem"; msg.textContent = "";
  document.getElementById("previa-importacao").hidden = true;
  if (!arquivo) return;

  let itens = null;
  try {
    const nomeArquivo = arquivo.name.toLowerCase();
    if (nomeArquivo.endsWith(".xml")) {
      itens = itensDeXmlNota(await arquivo.text());
    } else if (nomeArquivo.endsWith(".xls") || nomeArquivo.endsWith(".xlsx")) {
      const pasta = XLSX.read(await arquivo.arrayBuffer());
      const planilha = pasta.Sheets[pasta.SheetNames[0]];
      const linhas = XLSX.utils.sheet_to_json(planilha, { header: 1, defval: "" });
      itens = itensDePlanilha(linhas.filter((l) => l.length > 1));
    } else {
      const texto = (await arquivo.text()).replace(/^\uFEFF/, "");
      itens = itensDePlanilha(lerCsv(texto).filter((l) => l.length > 1));
    }
  } catch (erro) {
    console.error(erro);
  }
  if (!itens || itens.length === 0) {
    msg.textContent = "Não consegui ler esse arquivo. Aceito CSV do Bling, Excel (.xls/.xlsx) e XML da nota fiscal.";
    return;
  }

  const porCodigo = {};
  produtosCache.forEach((p) => { if (p.codigo_barras) porCodigo[p.codigo_barras] = p; });
  importacaoPendente = { novos: [], entradas: [] };
  itens.forEach((item) => {
    const existente = item.codigo_barras ? porCodigo[item.codigo_barras] : null;
    if (existente) {
      importacaoPendente.entradas.push({
        produto: existente, quantidade: item.quantidade,
        preco_custo: item.preco_custo, marca: item.marca
      });
    } else {
      importacaoPendente.novos.push(item);
    }
  });

  const semPrecoVenda = importacaoPendente.novos.filter((p) => p.preco_venda === 0).length;
  document.getElementById("resumo-importacao").innerHTML =
    `📋 Achei <strong>${itens.length} itens</strong> no arquivo:<br>` +
    `🆕 <strong>${importacaoPendente.novos.length} produtos novos</strong> serão cadastrados<br>` +
    `📦 <strong>${importacaoPendente.entradas.length} produtos que já existem</strong> receberão entrada de estoque<br>` +
    (semPrecoVenda ? `⚠️ ${semPrecoVenda} novos vêm sem preço de venda — depois é só ajustar na lista.<br>` : "") +
    `Confira e clique em confirmar — nada é importado antes disso.`;
  const temAlgo = importacaoPendente.novos.length + importacaoPendente.entradas.length > 0;
  document.getElementById("previa-importacao").hidden = !temAlgo;
  if (!temAlgo) msg.textContent = "Nada pra importar nesse arquivo.";
});
document.getElementById("btn-confirmar-importacao").addEventListener("click", async () => {
  const btn = document.getElementById("btn-confirmar-importacao");
  const msg = document.getElementById("msg-importacao");
  btn.disabled = true;
  let cadastrados = 0, entradasFeitas = 0, erros = 0;

  const novos = importacaoPendente.novos;
  for (let i = 0; i < novos.length; i += 100) {
    const lote = novos.slice(i, i + 100);
    btn.textContent = `Importando... ${Math.min(i + 100, novos.length)} de ${novos.length} novos`;
    const { data: inseridos, error } = await supabaseClient
      .from("produtos")
      .insert(lote.map(({ quantidade, ...p }) => p))
      .select("id");
    if (error || !inseridos) { erros += lote.length; continue; }
    cadastrados += inseridos.length;
    const movimentos = [];
    inseridos.forEach((inserido, indice) => {
      const qtd = lote[indice] ? lote[indice].quantidade : 0;
      if (qtd > 0) movimentos.push({
        produto_id: inserido.id, tipo: "entrada", quantidade: qtd,
        motivo: "Estoque inicial (importação)", usuario_id: usuarioAtual.id
      });
    });
    if (movimentos.length) await supabaseClient.from("movimentacoes_estoque").insert(movimentos);
  }

  const entradas = importacaoPendente.entradas;
  if (entradas.length) {
    btn.textContent = "Registrando entradas de estoque...";
    const movimentos = entradas
      .filter((e) => e.quantidade > 0)
      .map((e) => ({
        produto_id: e.produto.id, tipo: "entrada", quantidade: e.quantidade,
        motivo: "Entrada por importação de arquivo", usuario_id: usuarioAtual.id
      }));
    if (movimentos.length) {
      const { error } = await supabaseClient.from("movimentacoes_estoque").insert(movimentos);
      if (error) erros += movimentos.length; else entradasFeitas = movimentos.length;
    }
    for (const e of entradas) {
      const atualizar = {};
      if (e.preco_custo > 0 && Number(e.produto.preco_custo) === 0) atualizar.preco_custo = e.preco_custo;
      if (e.marca && !e.produto.marca) atualizar.marca = e.marca;
      if (Object.keys(atualizar).length) {
        await supabaseClient.from("produtos").update(atualizar).eq("id", e.produto.id);
      }
    }
  }

  btn.disabled = false;
  btn.textContent = "✅ Confirmar importação";
  document.getElementById("previa-importacao").hidden = true;
  document.getElementById("arquivo-importacao").value = "";
  importacaoPendente = { novos: [], entradas: [] };
  msg.className = "mensagem ok";
  msg.textContent = `Importação pronta: ${cadastrados} produtos cadastrados e ${entradasFeitas} entradas de estoque! 🎉` +
    (erros ? ` (${erros} deram erro — me avisa que a gente olha)` : "");
  carregarProdutos();
});

/* CAIXA */
function desenharResultadosGenerico(idBusca, idCaixa, aoClicar) {
  const termo = document.getElementById(idBusca).value.trim().toLowerCase();
  const caixa = document.getElementById(idCaixa);
  caixa.innerHTML = "";
  if (!termo) {
    caixa.innerHTML = '<p class="vazio">Digite o nome, a marca ou passe o código de barras.<br>Depois é só clicar no produto.</p>';
    return;
  }
  const achados = produtosCache.filter((p) => combinaBusca(p, termo));
  if (achados.length === 0) {
    caixa.innerHTML = '<p class="vazio">Nenhum produto com esse nome, marca ou código.</p>';
    return;
  }
  achados.slice(0, 30).forEach((p) => {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "resultado" + (p.estoque <= 0 ? " sem-estoque" : "");
    botao.innerHTML = `<span><span class="nome"></span><small>Estoque: ${p.estoque}</small></span>
                       <span class="preco">${formatarReal(p.preco_venda)}</span>`;
    botao.querySelector(".nome").textContent = nomeComMarca(p);
    botao.addEventListener("click", () => aoClicar(p));
    caixa.appendChild(botao);
  });
}
function desenharResultadosCaixa() {
  desenharResultadosGenerico("busca-caixa", "resultados-caixa", adicionarAoCarrinho);
}
function desenharResultadosDelivery() {
  desenharResultadosGenerico("busca-delivery", "resultados-delivery", adicionarAoDelivery);
}
document.getElementById("busca-caixa").addEventListener("input", desenharResultadosCaixa);
document.getElementById("busca-delivery").addEventListener("input", desenharResultadosDelivery);

function adicionarGenerico(lista, produto, desenhar) {
  const item = lista.find((i) => i.produto.id === produto.id);
  // Venda liberada mesmo com estoque zerado: o estoque fica negativo.
  if (item) item.quantidade++; else lista.push({ produto, quantidade: 1 });
  desenhar();
}
function adicionarAoCarrinho(produto) { adicionarGenerico(carrinho, produto, desenharCarrinho); }
function adicionarAoDelivery(produto) { adicionarGenerico(carrinhoDelivery, produto, desenharCarrinhoDelivery); }

function desenharListaGenerica(lista, idCaixa, idVazio, desenhar) {
  const caixa = document.getElementById(idCaixa);
  caixa.innerHTML = "";
  document.getElementById(idVazio).hidden = lista.length > 0;
  lista.forEach((item, indice) => {
    const div = document.createElement("div");
    div.className = "item-carrinho";
    div.innerHTML = `<div><span class="nome"></span>
      <small>${formatarReal(item.produto.preco_venda)} cada = ${formatarReal(item.produto.preco_venda * item.quantidade)}</small></div>
      <div class="qtd"><button type="button" data-acao="menos">−</button>
      <strong>${item.quantidade}</strong>
      <button type="button" data-acao="mais">+</button></div>`;
    div.querySelector(".nome").textContent = nomeComMarca(item.produto);
    div.querySelector('[data-acao="menos"]').addEventListener("click", () => {
      item.quantidade--;
      if (item.quantidade <= 0) lista.splice(indice, 1);
      desenhar();
    });
    div.querySelector('[data-acao="mais"]').addEventListener("click", () => {
      item.quantidade++; desenhar();
    });
    caixa.appendChild(div);
  });
}
function desenharCarrinho() {
  desenharListaGenerica(carrinho, "carrinho", "carrinho-vazio", desenharCarrinho);
  atualizarTotal();
}
function desenharCarrinhoDelivery() {
  desenharListaGenerica(carrinhoDelivery, "carrinho-delivery", "carrinho-delivery-vazio", desenharCarrinhoDelivery);
  atualizarTotalDelivery();
}
function totalVendaAtual() {
  const subtotal = carrinho.reduce((s, i) => s + i.produto.preco_venda * i.quantidade, 0);
  const desconto = parseFloat(document.getElementById("desconto").value) || 0;
  return Math.max(subtotal - desconto, 0);
}
function atualizarTroco() {
  const total = totalVendaAtual();
  const recebido = parseFloat(document.getElementById("valor-recebido").value) || 0;
  const linha = document.querySelector(".linha-troco");
  const msg = document.getElementById("msg-troco");
  document.getElementById("caixa-troco").hidden = formaPagamento !== "dinheiro";
  if (recebido > 0 && recebido < total) {
    document.getElementById("troco").textContent = formatarReal(total - recebido);
    linha.classList.add("falta");
    msg.textContent = "⚠️ Valor recebido menor que o total. Falta o valor acima.";
  } else {
    document.getElementById("troco").textContent = formatarReal(Math.max(recebido - total, 0));
    linha.classList.remove("falta");
    msg.textContent = "";
  }
}
function atualizarTotal() {
  document.getElementById("total-venda").textContent = formatarReal(totalVendaAtual());
  atualizarTroco();
}
document.getElementById("valor-recebido").addEventListener("input", atualizarTroco);
function atualizarTotalDelivery() {
  const subtotal = carrinhoDelivery.reduce((s, i) => s + i.produto.preco_venda * i.quantidade, 0);
  const taxa = parseFloat(document.getElementById("taxa-entrega").value) || 0;
  document.getElementById("total-delivery").textContent = formatarReal(subtotal + taxa);
}
document.getElementById("desconto").addEventListener("input", atualizarTotal);
document.getElementById("taxa-entrega").addEventListener("input", atualizarTotalDelivery);
document.querySelectorAll(".pagamentos button[data-pagamento]").forEach((b) => {
  b.addEventListener("click", () => {
    const sub = document.getElementById("sub-cartao");
    if (b.dataset.pagamento === "cartao") {
      sub.hidden = false;
      if (formaPagamento !== "credito" && formaPagamento !== "debito") {
        formaPagamento = "credito";
        document.querySelectorAll("[data-sub-pagamento]").forEach((x) =>
          x.classList.toggle("selecionado", x.dataset.subPagamento === "credito"));
      }
    } else {
      formaPagamento = b.dataset.pagamento;
      sub.hidden = true;
    }
    atualizarTroco();
    document.querySelectorAll(".pagamentos button[data-pagamento]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
  });
});
document.querySelectorAll("[data-sub-pagamento]").forEach((b) => {
  b.addEventListener("click", () => {
    formaPagamento = b.dataset.subPagamento;
    document.querySelectorAll("[data-sub-pagamento]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
  });
});
document.querySelectorAll("[data-pagamento-delivery]").forEach((b) => {
  b.addEventListener("click", () => {
    const sub = document.getElementById("sub-cartao-delivery");
    if (b.dataset.pagamentoDelivery === "cartao") {
      sub.hidden = false;
      if (formaPagamentoDelivery !== "credito" && formaPagamentoDelivery !== "debito") {
        formaPagamentoDelivery = "credito";
        document.querySelectorAll("[data-sub-pagamento-delivery]").forEach((x) =>
          x.classList.toggle("selecionado", x.dataset.subPagamentoDelivery === "credito"));
      }
    } else {
      formaPagamentoDelivery = b.dataset.pagamentoDelivery;
      sub.hidden = true;
    }
    document.querySelectorAll("[data-pagamento-delivery]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
  });
});
document.querySelectorAll("[data-sub-pagamento-delivery]").forEach((b) => {
  b.addEventListener("click", () => {
    formaPagamentoDelivery = b.dataset.subPagamentoDelivery;
    document.querySelectorAll("[data-sub-pagamento-delivery]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
  });
});
document.getElementById("btn-finalizar").addEventListener("click", async () => {
  const msg = document.getElementById("msg-venda");
  msg.className = "mensagem"; msg.textContent = "";
  if (carrinho.length === 0) { msg.textContent = "Adicione pelo menos um produto antes de finalizar."; return; }
  const btn = document.getElementById("btn-finalizar");
  btn.disabled = true; btn.textContent = "Registrando venda...";
  const { error } = await supabaseClient.rpc("registrar_venda", {
    p_itens: carrinho.map((i) => ({ produto_id: i.produto.id, quantidade: i.quantidade })),
    p_forma_pagamento: formaPagamento,
    p_desconto: parseFloat(document.getElementById("desconto").value) || 0,
    p_operador: nomeOperador()
  });
  btn.disabled = false; btn.textContent = "✅ Finalizar venda";
  if (error) { msg.textContent = "Não consegui registrar a venda: " + error.message; return; }
  const recebido = parseFloat(document.getElementById("valor-recebido").value) || 0;
  ultimaVenda = {
    itens: carrinho.map((i) => ({ nome: nomeComMarca(i.produto), quantidade: i.quantidade, preco: Number(i.produto.preco_venda) })),
    desconto: parseFloat(document.getElementById("desconto").value) || 0,
    total: totalVendaAtual(),
    forma_pagamento: formaPagamento,
    recebido: formaPagamento === "dinheiro" ? recebido : null,
    troco: formaPagamento === "dinheiro" && recebido > 0 ? Math.max(recebido - totalVendaAtual(), 0) : null,
    operador: nomeOperador(),
    criado_em: new Date().toISOString()
  };
  carrinho = [];
  document.getElementById("desconto").value = 0;
  document.getElementById("valor-recebido").value = "";
  document.getElementById("busca-caixa").value = "";
  desenharCarrinho();
  msg.className = "mensagem ok";
  msg.textContent = "Venda registrada e estoque baixado! 🎉";
  document.getElementById("resumo-venda").textContent =
    `Total: ${formatarReal(ultimaVenda.total)} • ${ultimaVenda.forma_pagamento}` +
    (ultimaVenda.troco !== null ? ` • Troco: ${formatarReal(ultimaVenda.troco)}` : "");
  document.getElementById("modal-imprimir").hidden = false;
  carregarProdutos();
  carregarHistorico();
  document.getElementById("busca-caixa").focus();
});

/* DELIVERY / CLIENTES */
async function carregarClientes() {
  const { data } = await supabaseClient
    .from("clientes").select("*").eq("ativo", true).order("nome").range(0, 1999);
  clientesCache = data || [];
  desenharResultadosClientes();
}
function desenharResultadosClientes() {
  const termo = document.getElementById("busca-cliente").value.trim().toLowerCase();
  const caixa = document.getElementById("resultados-clientes");
  caixa.innerHTML = "";
  if (!termo) return;
  const achados = clientesCache.filter((c) =>
    c.nome.toLowerCase().includes(termo) ||
    (c.telefone || "").includes(termo));
  if (achados.length === 0) {
    caixa.innerHTML = '<p class="vazio">Cliente não encontrado. Cadastra ele aqui embaixo. 👇</p>';
    return;
  }
  achados.slice(0, 20).forEach((c) => {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "resultado";
    botao.innerHTML = `<span><span class="nome"></span><small></small></span>`;
    botao.querySelector(".nome").textContent = c.nome;
    botao.querySelector("small").textContent =
      [c.telefone, c.endereco, c.bairro].filter(Boolean).join(" • ") || "Sem endereço cadastrado";
    botao.addEventListener("click", () => selecionarCliente(c));
    caixa.appendChild(botao);
  });
}
document.getElementById("busca-cliente").addEventListener("input", desenharResultadosClientes);
function selecionarCliente(cliente) {
  clienteSelecionado = cliente;
  const caixa = document.getElementById("cliente-selecionado");
  caixa.hidden = false;
  caixa.innerHTML = `✅ Cliente: <strong></strong><small></small>`;
  caixa.querySelector("strong").textContent = cliente.nome;
  caixa.querySelector("small").textContent =
    [cliente.telefone, cliente.endereco, cliente.bairro, cliente.referencia]
      .filter(Boolean).join(" • ") || "Sem endereço cadastrado";
  document.getElementById("resultados-clientes").innerHTML = "";
  document.getElementById("busca-cliente").value = "";
}
document.getElementById("form-cliente").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("msg-cliente");
  msg.className = "mensagem"; msg.textContent = "";
  const { data: cliente, error } = await supabaseClient.from("clientes").insert({
    nome: document.getElementById("c-nome").value.trim(),
    telefone: document.getElementById("c-telefone").value.trim() || null,
    endereco: document.getElementById("c-endereco").value.trim() || null,
    bairro: document.getElementById("c-bairro").value.trim() || null,
    referencia: document.getElementById("c-referencia").value.trim() || null
  }).select().single();
  if (error) { msg.textContent = "Não consegui cadastrar o cliente."; return; }
  e.target.reset();
  msg.className = "mensagem ok";
  msg.textContent = `Cliente "${cliente.nome}" cadastrado! ✅`;
  clientesCache.push(cliente);
  selecionarCliente(cliente);
});
document.getElementById("btn-criar-pedido").addEventListener("click", async () => {
  const msg = document.getElementById("msg-delivery");
  msg.className = "mensagem"; msg.textContent = "";
  if (!clienteSelecionado) { msg.textContent = "Selecione ou cadastre o cliente primeiro (passo 1)."; return; }
  if (carrinhoDelivery.length === 0) { msg.textContent = "Adicione pelo menos um produto ao pedido."; return; }
  const taxa = parseFloat(document.getElementById("taxa-entrega").value) || 0;
  const subtotal = carrinhoDelivery.reduce((s, i) => s + i.produto.preco_venda * i.quantidade, 0);
  const btn = document.getElementById("btn-criar-pedido");
  btn.disabled = true; btn.textContent = "Criando pedido...";

  const { data: venda, error } = await supabaseClient.from("vendas").insert({
    cliente_id: clienteSelecionado.id,
    forma_pagamento: formaPagamentoDelivery,
    desconto: 0,
    taxa_entrega: taxa,
    total: subtotal + taxa,
    status: "pendente",
    usuario_id: usuarioAtual.id,
    operador: nomeOperador()
  }).select().single();
  if (error) {
    btn.disabled = false; btn.textContent = "🚚 Criar pedido pendente";
    msg.textContent = "Não consegui criar o pedido: " + error.message;
    return;
  }
  const { error: erroItens } = await supabaseClient.from("venda_itens").insert(
    carrinhoDelivery.map((i) => ({
      venda_id: venda.id,
      produto_id: i.produto.id,
      quantidade: i.quantidade,
      preco_venda: i.produto.preco_venda,
      preco_custo: i.produto.preco_custo
    }))
  );
  btn.disabled = false; btn.textContent = "🚚 Criar pedido pendente";
  if (erroItens) { msg.textContent = "Pedido criado, mas os itens falharam: " + erroItens.message; return; }
  carrinhoDelivery = [];
  document.getElementById("taxa-entrega").value = 0;
  document.getElementById("busca-delivery").value = "";
  desenharCarrinhoDelivery();
  msg.className = "mensagem ok";
  msg.textContent = `Pedido de ${clienteSelecionado.nome} criado e pendente de entrega! 🚚`;
  carregarPendentes();
});
async function carregarPendentes() {
  const { data: pendentes } = await supabaseClient
    .from("vendas").select("*, clientes(nome, telefone, endereco, bairro, referencia)")
    .eq("status", "pendente").order("criado_em", { ascending: true });
  const lista = document.getElementById("lista-pendentes");
  lista.innerHTML = "";
  document.getElementById("sem-pendentes").hidden = (pendentes || []).length > 0;

  for (const pedido of pendentes || []) {
    const { data: itens } = await supabaseClient
      .from("venda_itens").select("*, produtos(nome, marca)")
      .eq("venda_id", pedido.id);
    const cliente = pedido.clientes || {};
    const div = document.createElement("div");
    div.className = "pedido-pendente";
    const itensTexto = (itens || [])
      .map((i) => `${i.quantidade}x ${i.produtos ? nomeComMarca(i.produtos) : "produto"}`)
      .join(", ");
    div.innerHTML = `<h3></h3><small class="endereco"></small><small class="itens"></small>
      <small class="total"></small>
      <div class="acoes">
        <button type="button" class="btn-confirmar-entrega">✅ Entregue e pago</button>
        <button type="button" class="btn-cancelar-pedido">Cancelar pedido</button>
      </div>`;
    div.querySelector("h3").textContent = `🚚 ${cliente.nome || "Cliente"} — ${formatarDataHora(pedido.criado_em)}`;
    div.querySelector(".endereco").textContent =
      [cliente.telefone, cliente.endereco, cliente.bairro, cliente.referencia]
        .filter(Boolean).join(" • ") || "Sem endereço cadastrado";
    div.querySelector(".itens").textContent = itensTexto;
    div.querySelector(".total").textContent =
      `Total: ${formatarReal(pedido.total)} (taxa de entrega ${formatarReal(pedido.taxa_entrega)}) — pagamento: ${pedido.forma_pagamento}` +
      (pedido.operador ? ` — registrado por ${pedido.operador}` : "");
    div.querySelector(".btn-confirmar-entrega").addEventListener("click", () => confirmarEntrega(pedido, itens || []));
    div.querySelector(".btn-cancelar-pedido").addEventListener("click", () => cancelarPedido(pedido));
    lista.appendChild(div);
  }
}
async function confirmarEntrega(pedido, itens) {
  if (!confirm("Confirmar que o pedido foi entregue e pago? O estoque será baixado e o valor entra no fluxo de caixa.")) return;
  const movimentos = itens.map((i) => ({
    produto_id: i.produto_id, tipo: "saida", quantidade: -i.quantidade,
    motivo: "Venda delivery entregue", usuario_id: usuarioAtual.id, operador: nomeOperador()
  }));
  const { error: erroMov } = await supabaseClient.from("movimentacoes_estoque").insert(movimentos);
  if (erroMov) { alert("Não consegui baixar o estoque: " + erroMov.message); return; }
  const { error } = await supabaseClient.from("vendas")
    .update({ status: "concluida" }).eq("id", pedido.id);
  if (error) { alert("Estoque baixado, mas não consegui concluir o pedido: " + error.message); return; }
  alert("Pedido entregue, pago e registrado no caixa! 🎉");
  carregarPendentes();
  carregarProdutos();
}
async function cancelarPedido(pedido) {
  if (!confirm("Cancelar esse pedido pendente? Ele não entra no caixa e o estoque não muda.")) return;
  const { error } = await supabaseClient.from("vendas")
    .update({ status: "cancelada" }).eq("id", pedido.id);
  if (error) { alert("Não consegui cancelar: " + error.message); return; }
  carregarPendentes();
}

/* FLUXO DE CAIXA */
function inicioDoPeriodo() {
  const agora = new Date();
  const inicio = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  if (periodoFluxo === "7dias") inicio.setDate(inicio.getDate() - 6);
  if (periodoFluxo === "30dias") inicio.setDate(inicio.getDate() - 29);
  return inicio.toISOString();
}
document.querySelectorAll(".periodos button[data-periodo]").forEach((b) => {
  b.addEventListener("click", () => {
    periodoFluxo = b.dataset.periodo;
    document.querySelectorAll(".periodos button[data-periodo]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
    carregarFluxo();
  });
});
async function carregarFluxo() {
  const desde = inicioDoPeriodo();
  const { data: vendas } = await supabaseClient
    .from("vendas").select("*").eq("status", "concluida")
    .gte("criado_em", desde).order("criado_em", { ascending: false });
  const { data: despesas } = await supabaseClient
    .from("despesas").select("*")
    .gte("criado_em", desde).order("criado_em", { ascending: false });

  let lucroVendas = 0;
  if (vendas && vendas.length > 0) {
    const { data: itens } = await supabaseClient
      .from("venda_itens").select("*")
      .in("venda_id", vendas.map((v) => v.id));
    lucroVendas = (itens || []).reduce(
      (s, i) => s + (i.preco_venda - i.preco_custo) * i.quantidade, 0);
    lucroVendas -= vendas.reduce((s, v) => s + Number(v.desconto || 0), 0);
    lucroVendas += vendas.reduce((s, v) => s + Number(v.taxa_entrega || 0), 0);
  }

  const entradas = (vendas || []).reduce((s, v) => s + Number(v.total), 0);
  const saidas = (despesas || []).reduce((s, d) => s + Number(d.valor), 0);
  document.getElementById("resumo-entradas").textContent = formatarReal(entradas);
  document.getElementById("resumo-saidas").textContent = formatarReal(saidas);
  document.getElementById("resumo-lucro").textContent = formatarReal(lucroVendas - saidas);

  const movimentos = [
    ...(vendas || []).map((v) => ({
      data: v.criado_em, titulo: v.cliente_id ? "Venda delivery" : "Venda",
      detalhe: v.forma_pagamento + (v.operador ? " • " + v.operador : ""), valor: Number(v.total), entrada: true
    })),
    ...(despesas || []).map((d) => ({
      data: d.criado_em, titulo: d.descricao, detalhe: d.categoria || "Despesa", valor: Number(d.valor), entrada: false
    }))
  ].sort((a, b) => new Date(b.data) - new Date(a.data));

  const lista = document.getElementById("lista-movimentos");
  lista.innerHTML = "";
  document.getElementById("sem-movimentos").hidden = movimentos.length > 0;
  movimentos.slice(0, 30).forEach((m) => {
    const div = document.createElement("div");
    div.className = "movimento";
    div.innerHTML = `<div><span class="titulo"></span><small></small></div>
      <span class="${m.entrada ? "valor-entrada" : "valor-saida"}">${m.entrada ? "+" : "−"} ${formatarReal(m.valor)}</span>`;
    div.querySelector(".titulo").textContent = (m.entrada ? "💵 " : "🧾 ") + m.titulo;
    div.querySelector("small").textContent = `${m.detalhe} • ${formatarDataHora(m.data)}`;
    lista.appendChild(div);
  });
}
document.getElementById("form-despesa").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("msg-despesa");
  msg.className = "mensagem"; msg.textContent = "";
  const { error } = await supabaseClient.from("despesas").insert({
    descricao: document.getElementById("d-descricao").value.trim(),
    valor: parseFloat(document.getElementById("d-valor").value) || 0,
    categoria: document.getElementById("d-categoria").value.trim() || null,
    usuario_id: usuarioAtual.id
  });
  if (error) { msg.textContent = "Não consegui lançar. Só o financeiro lança despesas."; return; }
  e.target.reset();
  msg.className = "mensagem ok";
  msg.textContent = "Despesa lançada! ✅";
  carregarFluxo();
});

/* RELATÓRIOS / GRÁFICO */
document.querySelectorAll("[data-periodo-grafico]").forEach((b) => {
  b.addEventListener("click", () => {
    diasGrafico = parseInt(b.dataset.periodoGrafico);
    document.querySelectorAll("[data-periodo-grafico]").forEach((x) =>
      x.classList.toggle("selecionado", x === b));
    carregarGrafico();
  });
});
async function carregarGrafico() {
  const hoje = new Date();
  const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  inicio.setDate(inicio.getDate() - (diasGrafico - 1));

  const { data: vendas } = await supabaseClient
    .from("vendas").select("*").eq("status", "concluida")
    .gte("criado_em", inicio.toISOString());
  const { data: despesas } = await supabaseClient
    .from("despesas").select("*")
    .gte("criado_em", inicio.toISOString());

  let itens = [];
  if (vendas && vendas.length > 0) {
    const resposta = await supabaseClient
      .from("venda_itens").select("*")
      .in("venda_id", vendas.map((v) => v.id));
    itens = resposta.data || [];
  }
  const vendaPorId = {};
  (vendas || []).forEach((v) => { vendaPorId[v.id] = v; });

  const dias = [];
  for (let i = 0; i < diasGrafico; i++) {
    const dia = new Date(inicio);
    dia.setDate(inicio.getDate() + i);
    dias.push({
      rotulo: dia.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      chave: dia.toDateString(),
      entradas: 0, saidas: 0, lucro: 0
    });
  }
  const porChave = {};
  dias.forEach((d) => { porChave[d.chave] = d; });

  (vendas || []).forEach((v) => {
    const dia = porChave[new Date(v.criado_em).toDateString()];
    if (!dia) return;
    dia.entradas += Number(v.total);
    dia.lucro -= Number(v.desconto || 0);
    dia.lucro += Number(v.taxa_entrega || 0);
  });
  itens.forEach((i) => {
    const venda = vendaPorId[i.venda_id];
    if (!venda) return;
    const dia = porChave[new Date(venda.criado_em).toDateString()];
    if (dia) dia.lucro += (i.preco_venda - i.preco_custo) * i.quantidade;
  });
  (despesas || []).forEach((d) => {
    const dia = porChave[new Date(d.criado_em).toDateString()];
    if (!dia) return;
    dia.saidas += Number(d.valor);
    dia.lucro -= Number(d.valor);
  });

  const temDados = dias.some((d) => d.entradas > 0 || d.saidas > 0);
  document.getElementById("grafico-vazio").hidden = temDados;

  if (graficoAtual) graficoAtual.destroy();
  graficoAtual = new Chart(document.getElementById("grafico"), {
    type: "bar",
    data: {
      labels: dias.map((d) => d.rotulo),
      datasets: [
        { label: "Entrou (vendas)", data: dias.map((d) => d.entradas), backgroundColor: "#15803d", borderRadius: 6 },
        { label: "Saiu (despesas)", data: dias.map((d) => d.saidas), backgroundColor: "#d90429", borderRadius: 6 },
        { label: "Lucro do dia", data: dias.map((d) => d.lucro), backgroundColor: "#123a9e", borderRadius: 6 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => " " + item.dataset.label + ": " + formatarReal(item.parsed.y)
          }
        }
      },
      scales: { y: { ticks: { callback: (valor) => formatarReal(valor) } } }
    }
  });
}
/* HISTÓRICO DE VENDAS + CUPOM */
async function carregarHistorico() {
  const caixa = document.getElementById("historico-vendas");
  if (!caixa) return;
  const { data: vendas, error } = await supabaseClient
    .from("vendas").select("*").eq("status", "concluida")
    .order("criado_em", { ascending: false }).range(0, 49);
  if (error) { console.error(error); return; }
  document.getElementById("sem-historico").hidden = (vendas || []).length > 0;
  caixa.innerHTML = "";
  (vendas || []).forEach((v) => {
    const div = document.createElement("div");
    div.className = "item-historico";
    div.innerHTML = `<div><strong>${formatarReal(v.total)}</strong> • ${v.forma_pagamento}${v.cliente_id ? " • 🚚 delivery" : ""}
      <small>${formatarDataHora(v.criado_em)}${v.operador ? " • " + v.operador : ""}</small></div>
      <button type="button" class="btn-cupom">🖨️ Cupom</button>`;
    div.querySelector(".btn-cupom").addEventListener("click", () => reimprimirCupom(v));
    caixa.appendChild(div);
  });
}
async function reimprimirCupom(venda) {
  const { data: itens } = await supabaseClient
    .from("venda_itens").select("quantidade, preco_venda, produtos(nome, marca)")
    .eq("venda_id", venda.id);
  imprimirCupom({
    itens: (itens || []).map((i) => ({
      nome: i.produtos ? nomeComMarca(i.produtos) : "Produto",
      quantidade: i.quantidade, preco: Number(i.preco_venda)
    })),
    desconto: Number(venda.desconto || 0),
    taxa_entrega: Number(venda.taxa_entrega || 0),
    total: Number(venda.total),
    forma_pagamento: venda.forma_pagamento,
    recebido: null, troco: null,
    operador: venda.operador,
    criado_em: venda.criado_em
  });
}
function imprimirCupom(venda) {
  const linhas = venda.itens.map((i) =>
    `<tr><td>${i.quantidade}x ${i.nome}</td><td style="text-align:right">${formatarReal(i.preco * i.quantidade)}</td></tr>
     <tr><td colspan="2" style="color:#555">${formatarReal(i.preco)} cada</td></tr>`).join("");
  const janela = window.open("", "_blank", "width=380,height=600");
  if (!janela) { alert("O navegador bloqueou a janela do cupom. Libere pop-ups pra este site."); return; }
  janela.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
    <title>Cupom Gestão Tech — Demonstração</title>
    <style>body{font-family:monospace;width:72mm;margin:0 auto;padding:8px;color:#000}
    h1{font-size:16px;text-align:center;margin:4px 0} .centro{text-align:center}
    table{width:100%;border-collapse:collapse;font-size:13px}
    .total{font-size:16px;font-weight:bold;border-top:1px dashed #000;padding-top:6px}
    hr{border:0;border-top:1px dashed #000}</style></head><body>
    <h1>GESTÃO TECH — DEMONSTRAÇÃO</h1>
    <p class="centro">Cupom de compra<br>${new Date(venda.criado_em).toLocaleString("pt-BR")}</p>
    <hr><table>${linhas}</table><hr>
    <table>
    ${venda.desconto > 0 ? `<tr><td>Desconto</td><td style="text-align:right">- ${formatarReal(venda.desconto)}</td></tr>` : ""}
    ${venda.taxa_entrega > 0 ? `<tr><td>Taxa de entrega</td><td style="text-align:right">${formatarReal(venda.taxa_entrega)}</td></tr>` : ""}
    <tr class="total"><td>TOTAL</td><td style="text-align:right">${formatarReal(venda.total)}</td></tr>
    <tr><td>Pagamento</td><td style="text-align:right">${venda.forma_pagamento}</td></tr>
    ${venda.recebido ? `<tr><td>Recebido</td><td style="text-align:right">${formatarReal(venda.recebido)}</td></tr>` : ""}
    ${venda.troco !== null && venda.troco !== undefined ? `<tr><td>Troco</td><td style="text-align:right">${formatarReal(venda.troco)}</td></tr>` : ""}
    ${venda.operador ? `<tr><td>Operador</td><td style="text-align:right">${venda.operador}</td></tr>` : ""}
    </table><hr>
    <p class="centro">Obrigado pela preferência! 💊<br>Sistema Gestão Tech • Grupo AFL</p>
    </body></html>`);
  janela.document.close();
  janela.focus();
  janela.print();
}
document.getElementById("btn-imprimir-sim").addEventListener("click", () => {
  document.getElementById("modal-imprimir").hidden = true;
  if (ultimaVenda) imprimirCupom(ultimaVenda);
});
document.getElementById("btn-imprimir-nao").addEventListener("click", () => {
  document.getElementById("modal-imprimir").hidden = true;
  document.getElementById("busca-caixa").focus();
});


/* FECHAMENTO DE CAIXA */
let fechamentoAtual = { dinheiro: 0, pix: 0, credito: 0, debito: 0, cartao: 0, total: 0 };
function operadorFechamento() {
  if (perfilAtual && perfilAtual.cargo !== "caixa") {
    return document.getElementById("fechamento-operador").value;
  }
  return nomeOperador();
}
async function carregarFechamento() {
  document.getElementById("fechamento-operador-box").hidden =
    !(perfilAtual && perfilAtual.cargo !== "caixa");
  const nome = operadorFechamento();
  document.getElementById("fechamento-quem").textContent =
    "Turno de hoje — " + nome + " · " + new Date().toLocaleDateString("pt-BR");
  const { data: ultimoFech } = await supabaseClient.from("fechamentos_caixa")
    .select("criado_em").eq("operador", nome)
    .order("criado_em", { ascending: false }).limit(1);
  const desde = ultimoFech && ultimoFech.length ? ultimoFech[0].criado_em : null;
  let consulta = supabaseClient.from("vendas").select("total, forma_pagamento, operador")
    .eq("status", "concluida");
  if (desde) consulta = consulta.gt("criado_em", desde);
  consulta = consulta.eq("operador", nome);
  const { data, error } = await consulta;
  fechamentoAtual = { dinheiro: 0, pix: 0, credito: 0, debito: 0, cartao: 0, total: 0 };
  if (!error && data) data.forEach((v) => {
    const valor = Number(v.total) || 0;
    fechamentoAtual.total += valor;
    if (fechamentoAtual[v.forma_pagamento] !== undefined) fechamentoAtual[v.forma_pagamento] += valor;
  });
  document.getElementById("fech-dinheiro").textContent = formatarReal(fechamentoAtual.dinheiro);
  document.getElementById("fech-pix").textContent = formatarReal(fechamentoAtual.pix);
  document.getElementById("fech-credito").textContent = formatarReal(fechamentoAtual.credito + fechamentoAtual.cartao);
  document.getElementById("fech-debito").textContent = formatarReal(fechamentoAtual.debito);
  document.getElementById("fech-total").textContent = formatarReal(fechamentoAtual.total);
  atualizarDiferencaFechamento();
  carregarListaFechamentos();
}
function atualizarDiferencaFechamento() {
  const esperado = fechamentoAtual.dinheiro;
  document.getElementById("fech-esperado").textContent = formatarReal(esperado);
  const campo = document.getElementById("fech-contado");
  const aviso = document.getElementById("fech-diferenca");
  if (campo.value === "") { aviso.textContent = ""; return null; }
  const diferenca = (Number(campo.value) || 0) - esperado;
  aviso.textContent = Math.abs(diferenca) < 0.005
    ? "✅ Gaveta bateu certinho!"
    : (diferenca > 0 ? "⚠️ Sobrou " + formatarReal(diferenca) : "⚠️ Faltou " + formatarReal(-diferenca));
  aviso.style.color = Math.abs(diferenca) < 0.005 ? "#15803d" : "#d90429";
  aviso.style.fontWeight = "bold";
  atualizarDiferencaMaquina();
  return diferenca;
}
function atualizarDiferencaMaquina() {
  const pares = [
    ["Crédito", "fech-maq-credito", fechamentoAtual.credito + fechamentoAtual.cartao],
    ["Débito", "fech-maq-debito", fechamentoAtual.debito],
    ["Pix", "fech-maq-pix", fechamentoAtual.pix]
  ];
  const partes = [];
  pares.forEach(([nome, id, sistema]) => {
    const campo = document.getElementById(id);
    if (campo.value === "") return;
    const dif = (Number(campo.value) || 0) - sistema;
    partes.push(Math.abs(dif) < 0.005 ? nome + " ✅ bateu"
      : nome + (dif > 0 ? " sobrou " : " faltou ") + formatarReal(Math.abs(dif)));
  });
  const aviso = document.getElementById("fech-diferenca-maquina");
  aviso.textContent = partes.join(" · ");
  aviso.style.fontWeight = "bold";
}
["fech-contado", "fech-maq-credito", "fech-maq-debito", "fech-maq-pix"].forEach((id) =>
  document.getElementById(id).addEventListener("input", atualizarDiferencaFechamento));
document.getElementById("botao-fechar-caixa").addEventListener("click", async () => {
  const campo = document.getElementById("fech-contado");
  if (campo.value === "") { alert("Digite o dinheiro contado na gaveta antes de fechar."); campo.focus(); return; }
  const contado = Number(campo.value) || 0;
  const esperado = fechamentoAtual.dinheiro;
  if (!confirm("Fechar o caixa de " + operadorFechamento() + "?\nEsperado: " + formatarReal(esperado) +
    "\nContado: " + formatarReal(contado))) return;
  const { error } = await supabaseClient.from("fechamentos_caixa").insert({
    operador: operadorFechamento(),
    total_dinheiro: fechamentoAtual.dinheiro,
    total_pix: fechamentoAtual.pix,
    total_cartao: fechamentoAtual.credito + fechamentoAtual.debito + fechamentoAtual.cartao,
    total_credito: fechamentoAtual.credito + fechamentoAtual.cartao,
    total_debito: fechamentoAtual.debito,
    maquina_credito: Number(document.getElementById("fech-maq-credito").value) || 0,
    maquina_debito: Number(document.getElementById("fech-maq-debito").value) || 0,
    maquina_pix: Number(document.getElementById("fech-maq-pix").value) || 0,
    total_geral: fechamentoAtual.total,
    fundo_caixa: 0,
    esperado_gaveta: esperado,
    contado_gaveta: contado,
    diferenca: contado - esperado,
    observacao: null
  });
  if (error) { console.error(error); alert("Não consegui salvar o fechamento. A tabela fechamentos_caixa já foi criada no Supabase?"); return; }
  alert("Caixa fechado e registrado! ✅");
  campo.value = ""; ["fech-maq-credito","fech-maq-debito","fech-maq-pix"].forEach((id) => document.getElementById(id).value = "");
  carregarListaFechamentos();
});
async function carregarListaFechamentos() {
  const lista = document.getElementById("lista-fechamentos");
  const { data, error } = await supabaseClient.from("fechamentos_caixa")
    .select("*").order("criado_em", { ascending: false }).limit(20);
  if (error || !data || !data.length) { lista.innerHTML = "<p>Nenhum fechamento registrado ainda.</p>"; return; }
  lista.innerHTML = data.map((f) => {
    const dif = Number(f.diferenca) || 0;
    const difTexto = Math.abs(dif) < 0.005 ? "✅ bateu"
      : (dif > 0 ? "sobrou " + formatarReal(dif) : "faltou " + formatarReal(-dif));
    return `<div class="item-historico"><strong>${f.operador}</strong> · ${formatarDataHora(f.criado_em)}<br>
      Dinheiro ${formatarReal(f.total_dinheiro)} · Pix ${formatarReal(f.total_pix)} · Crédito ${formatarReal(f.total_credito ?? f.total_cartao)} · Débito ${formatarReal(f.total_debito ?? 0)} · Total ${formatarReal(f.total_geral)}<br>
      Gaveta: esperado ${formatarReal(f.esperado_gaveta)}, contado ${formatarReal(f.contado_gaveta)} — ${difTexto}
      ${f.observacao ? "<br>Obs.: " + f.observacao : ""}
      ${perfilAtual && perfilAtual.cargo !== "caixa" ? `<br><button type="button" onclick="corrigirFechamento('${f.id}', ${Number(f.contado_gaveta) || 0}, ${Number(f.esperado_gaveta) || 0})">✏️ Corrigir contado</button>
      <button type="button" onclick="excluirFechamento('${f.id}')">🗑️ Excluir fechamento</button>` : ""}</div>`;
  }).join("");
}

/* BLOQUEIO: caixa com fechamento de dia anterior pendente */
async function verificarFechamentoPendente() {
  if (!perfilAtual || perfilAtual.cargo !== "caixa" || !operadorAtual) return false;
  const inicioHoje = new Date(); inicioHoje.setHours(0, 0, 0, 0);
  const { data: ultimo } = await supabaseClient.from("fechamentos_caixa")
    .select("criado_em").eq("operador", nomeOperador())
    .order("criado_em", { ascending: false }).limit(1);
  const desde = ultimo && ultimo.length ? ultimo[0].criado_em : "1970-01-01T00:00:00Z";
  const { data: vendasAntigas } = await supabaseClient.from("vendas")
    .select("id").eq("status", "concluida").eq("operador", nomeOperador())
    .gt("criado_em", desde).lt("criado_em", inicioHoje.toISOString()).limit(1);
  return !!(vendasAntigas && vendasAntigas.length);
}

document.getElementById("fechamento-operador").addEventListener("change", carregarFechamento);

async function corrigirFechamento(id, contadoAtual, esperado) {
  const novo = prompt("Dinheiro contado correto na gaveta (R$):", String(contadoAtual).replace(".", ","));
  if (novo === null) return;
  const valor = Number(String(novo).replace(",", "."));
  if (isNaN(valor) || valor < 0) { alert("Valor inválido."); return; }
  const { error } = await supabaseClient.from("fechamentos_caixa")
    .update({ contado_gaveta: valor, diferenca: valor - esperado }).eq("id", id);
  if (error) { alert("Não consegui corrigir: " + error.message); return; }
  alert("Fechamento corrigido! ✅");
  carregarListaFechamentos();
}
async function excluirFechamento(id) {
  if (!confirm("Excluir este fechamento? O caixa volta a ficar pendente e precisará fechar de novo.")) return;
  const { error } = await supabaseClient.from("fechamentos_caixa").delete().eq("id", id);
  if (error) { alert("Não consegui excluir: " + error.message); return; }
  alert("Fechamento excluído. O operador pode fechar de novo.");
  carregarFechamento();
}
/* ============ DOCK MAGNÉTICO DO MENU ============
   Adaptado da referência enviada pelo Walison: ao passar o mouse, o item
   mais próximo cresce, os vizinhos se afastam e a barra ganha respiro nas
   pontas, tudo com física de mola. No toque, o menu funciona normalmente. */
(function dockMagnetico() {
  const menu = document.querySelector(".menu");
  if (!menu || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const PAD_X = 18;
  let itens = [];
  let mouseX = null;
  let rafId = null;

  function medir() {
    const r = menu.getBoundingClientRect();
    itens = [...menu.querySelectorAll("button[data-tela]:not([hidden])")].map((el) => {
      const b = el.getBoundingClientRect();
      return {
        el,
        cx: b.left - r.left + b.width / 2,
        w: b.width,
        escala: 1,
        escalaAlvo: 1,
        desloc: 0,
        deslocAlvo: 0,
        velE: 0,
        velD: 0
      };
    });
  }

  function definirAlvos() {
    if (!itens.length) return;
    const primeiroX = itens[0].cx;
    const ultimoX = itens[itens.length - 1].cx;
    const alcance = Math.max(1, ultimoX - primeiroX);
    const razao = mouseX === null ? 0.5 : Math.max(0, Math.min(1, (mouseX - primeiroX) / alcance));
    let totalExtra = 0;

    itens.forEach((item) => {
      const distancia = mouseX === null ? Infinity : Math.abs(mouseX - item.cx);
      const influencia = Math.exp(-(distancia * distancia) / (2 * 72 * 72));
      item.escalaAlvo = 1 + influencia * 0.22;
      totalExtra += item.w * (item.escalaAlvo - 1);
    });

    const respiro = PAD_X + totalExtra * 0.28;
    menu.style.paddingLeft = respiro.toFixed(2) + "px";
    menu.style.paddingRight = respiro.toFixed(2) + "px";

    let acumulado = 0;
    itens.forEach((item) => {
      const extra = item.w * (item.escalaAlvo - 1);
      item.deslocAlvo = mouseX === null ? 0 : (acumulado + extra / 2 - totalExtra * razao) * 0.55;
      acumulado += extra;
    });
  }

  function passo() {
    let movendo = false;
    itens.forEach((item) => {
      item.velE = (item.velE + (item.escalaAlvo - item.escala) * 0.18) * 0.72;
      item.velD = (item.velD + (item.deslocAlvo - item.desloc) * 0.18) * 0.72;
      item.escala += item.velE;
      item.desloc += item.velD;
      if (Math.abs(item.escalaAlvo - item.escala) > 0.001 || Math.abs(item.deslocAlvo - item.desloc) > 0.05) movendo = true;
      item.el.style.transform =
        "translate3d(" + item.desloc.toFixed(2) + "px, 0, 0) scale(" + item.escala.toFixed(4) + ")";
    });
    rafId = movendo ? requestAnimationFrame(passo) : null;
  }

  function acordar() {
    if (!rafId) rafId = requestAnimationFrame(passo);
  }

  menu.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    if (!itens.length) medir();
    const r = menu.getBoundingClientRect();
    mouseX = e.clientX - r.left;
    definirAlvos();
    acordar();
  });

  menu.addEventListener("pointerleave", () => {
    mouseX = null;
    definirAlvos();
    acordar();
  });

  new ResizeObserver(() => { medir(); definirAlvos(); }).observe(menu);
  medir();
})();
