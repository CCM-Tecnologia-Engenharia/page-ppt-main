/* ============================================================
   server.js — servidor do Gerenciador de Apresentações OCI

   A aplicação era estática (Nginx). Passou a precisar de escrita:
   as apresentações salvas ficam em `cenarios/`, no próprio servidor,
   para que qualquer pessoa da equipe reabra o que já foi montado.

   Sem dependências externas — só a biblioteca padrão do Node. Isso
   mantém o deploy com uma imagem só e sem `npm install` no build.
   ============================================================ */
'use strict';

var http = require('http');
var fs   = require('fs');
var path = require('path');

var PORTA = Number(process.env.PORTA || process.env.PORT || 8680);
var RAIZ  = __dirname;
var DIR   = path.join(RAIZ, 'cenarios');

/* Extensão da apresentação salva. É JSON, mas o sufixo próprio separa o que a
   aplicação gravou dos JSONs de dimensionamento soltos na mesma pasta — que
   continuam podendo ser importados à mão. */
var EXT = '.ccm.json';

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.woff2':'font/woff2'
};

/* Limite de corpo: um cenário com várias imagens de arquitetura em data URI
   passa fácil de 10 MB. Sem teto, um POST malformado consumiria memória até
   derrubar o processo. */
var MAX_BODY = 64 * 1024 * 1024;

function json(res, code, obj) {
  var b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': b.length,
    'Cache-Control': 'no-store'
  });
  res.end(b);
}

/* Nome de arquivo a partir do nome do cliente.

   O nome vem da digitação do usuário e é usado para montar um caminho: sem
   normalizar, "../../etc/x" escreveria fora da pasta. Aqui tudo que não for
   letra, número, espaço, hífen ou sublinhado cai fora, e o resultado é um nome
   simples — sem separador de diretório, sem "..". */
function arquivoDe(cliente) {
  var base = String(cliente || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')  /* tira acentos */
    .replace(/[^A-Za-z0-9 _-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ /g, '-')
    .toLowerCase()
    .slice(0, 80);
  return base ? base + EXT : '';
}

/* Confere que o caminho resolvido continua dentro da pasta de cenários. É a
   checagem que vale: `arquivoDe` já limpa o nome, mas esta é a que garante o
   confinamento mesmo se aquela mudar. */
function dentroDeCenarios(p) {
  var rel = path.relative(DIR, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function lerCorpo(req, cb) {
  var partes = [], total = 0, estourou = false;
  req.on('data', function (c) {
    if (estourou) return;
    total += c.length;
    if (total > MAX_BODY) { estourou = true; cb(new Error('corpo grande demais')); req.destroy(); return; }
    partes.push(c);
  });
  req.on('end', function () { if (!estourou) cb(null, Buffer.concat(partes).toString('utf8')); });
  req.on('error', function (e) { if (!estourou) cb(e); });
}

/* ---- API ---- */

/* Lista o que está salvo. Lê só o cabeçalho de cada arquivo (cliente, data,
   contagem) — mandar os cenários inteiros deixaria a tela inicial pesada. */
function listar(res) {
  fs.readdir(DIR, function (err, arqs) {
    if (err) return json(res, 200, { itens: [] });
    var itens = [];
    arqs.filter(function (f) { return f.toLowerCase().endsWith(EXT); }).forEach(function (f) {
      try {
        var j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
        var st = fs.statSync(path.join(DIR, f));
        itens.push({
          arquivo: f,
          cliente: j.cfg && j.cfg.cliente ? j.cfg.cliente : f.replace(EXT, ''),
          data: j.cfg && j.cfg.data ? j.cfg.data : '',
          salvoEm: (j.salvoEm || st.mtime.toISOString()),
          cenarios: (j.cenarios || []).length,
          hosts: (j.cenarios || []).reduce(function (a, c) {
            return a + ((c.bruto && c.bruto.data) ? c.bruto.data.length : 0);
          }, 0)
        });
      } catch (e) { /* arquivo corrompido não derruba a listagem */ }
    });
    itens.sort(function (a, b) { return String(b.salvoEm).localeCompare(String(a.salvoEm)); });
    json(res, 200, { itens: itens });
  });
}

function salvar(req, res) {
  lerCorpo(req, function (err, txt) {
    if (err) return json(res, 413, { erro: err.message });
    var j;
    try { j = JSON.parse(txt); } catch (e) { return json(res, 400, { erro: 'JSON inválido' }); }

    var cliente = j.cfg && j.cfg.cliente;
    var nome = arquivoDe(cliente);
    if (!nome) return json(res, 400, { erro: 'informe o nome do cliente' });

    var destino = path.join(DIR, nome);
    if (!dentroDeCenarios(destino)) return json(res, 400, { erro: 'nome inválido' });

    j.salvoEm = new Date().toISOString();
    fs.mkdir(DIR, { recursive: true }, function () {
      /* Grava em temporário e renomeia: se o processo cair no meio da escrita,
         o arquivo anterior continua íntegro em vez de virar um JSON cortado. */
      var tmp = destino + '.tmp';
      fs.writeFile(tmp, JSON.stringify(j), 'utf8', function (e) {
        if (e) return json(res, 500, { erro: 'falha ao gravar: ' + e.message });
        fs.rename(tmp, destino, function (e2) {
          if (e2) return json(res, 500, { erro: 'falha ao gravar: ' + e2.message });
          json(res, 200, { ok: true, arquivo: nome, salvoEm: j.salvoEm });
        });
      });
    });
  });
}

function abrir(res, arquivo) {
  var p = path.join(DIR, path.basename(String(arquivo || '')));
  if (!dentroDeCenarios(p) || !p.toLowerCase().endsWith(EXT)) {
    return json(res, 400, { erro: 'nome inválido' });
  }
  fs.readFile(p, 'utf8', function (err, txt) {
    if (err) return json(res, 404, { erro: 'apresentação não encontrada' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(txt);
  });
}

function remover(res, arquivo) {
  var p = path.join(DIR, path.basename(String(arquivo || '')));
  if (!dentroDeCenarios(p) || !p.toLowerCase().endsWith(EXT)) {
    return json(res, 400, { erro: 'nome inválido' });
  }
  fs.unlink(p, function (err) {
    if (err) return json(res, 404, { erro: 'apresentação não encontrada' });
    json(res, 200, { ok: true });
  });
}

/* ---- estáticos ---- */
function estatico(req, res, pathname) {
  var rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (rel === '' || rel === 'index.html') rel = 'gerenciador.html';
  var p = path.join(RAIZ, rel);
  var relCheck = path.relative(RAIZ, p);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    res.writeHead(403); return res.end('403');
  }
  fs.stat(p, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('404'); }
    var ext = path.extname(p).toLowerCase();
    var h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size };
    /* template.json e os .js mudam junto com a aplicação: servir versão velha
       depois de atualizar geraria deck com seções desatualizadas. */
    if (ext === '.json' || ext === '.js') h['Cache-Control'] = 'no-cache';
    res.writeHead(200, h);
    fs.createReadStream(p).pipe(res);
  });
}

var servidor = http.createServer(function (req, res) {
  /* WHATWG URL em vez de url.parse(): a antiga é depreciada e normaliza mal
     caminhos com escape, o que importa aqui porque o pathname vira caminho de
     arquivo. A base é fixa e descartada — só o pathname e a query são usados. */
  var u;
  try { u = new URL(req.url, 'http://localhost'); }
  catch (e) { res.writeHead(400); return res.end('400'); }
  var p = u.pathname;
  var q = function (k) { return u.searchParams.get(k) || ''; };

  if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok\n'); }

  /* Rota da API tolerante à forma da URL: barra no fim e diferença de caixa não
     mudam o recurso pedido, e casar só a string exata devolvia 405 — um erro
     que se confunde com "o servidor errado está no ar". */
  var rota = p.toLowerCase().replace(/\/+$/, '');

  if (rota === '/api/apresentacoes') {
    if (req.method === 'GET')  return listar(res);
    if (req.method === 'POST') return salvar(req, res);
    res.writeHead(405, { 'Allow': 'GET, POST' }); return res.end();
  }
  if (rota === '/api/apresentacao') {
    if (req.method === 'GET')    return abrir(res, q('arquivo'));
    if (req.method === 'DELETE') return remover(res, q('arquivo'));
    res.writeHead(405, { 'Allow': 'GET, DELETE' }); return res.end();
  }
  /* Qualquer outro /api/... é engano de caminho, não arquivo estático: um 404
     em JSON diz isso, enquanto cair no servidor de arquivos devolveria um 404
     de HTML que não ajuda a diagnosticar. */
  if (rota.indexOf('/api/') === 0 || rota === '/api') {
    return json(res, 404, { erro: 'endpoint inexistente: ' + p });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  estatico(req, res, p);
});

servidor.listen(PORTA, function () {
  console.log('Gerenciador de Apresentações OCI em http://0.0.0.0:' + PORTA + '/');
  console.log('Apresentações salvas em: ' + DIR);
});
