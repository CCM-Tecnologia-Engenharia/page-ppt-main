/* ============================================================
   builder.js — monta o HTML final da apresentação
   Seções fixas (OCI) vêm de template.json; as do ambiente do
   cliente são geradas a partir dos cenários importados.
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function nf(n) {
    n = Math.round((Number(n) || 0) * 100) / 100;
    return n.toLocaleString('pt-BR');
  }
  function gb(n) { return nf(n) + ' GB'; }
  function osBadge(so) {
    var cls = /windows/i.test(so) ? 'win' : 'lin';
    return so ? '<span class="os ' + cls + '">' + esc(so) + '</span>' : '—';
  }
  function slug(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  }

  /* ---------- seções do ambiente, por cenário ---------- */

  /* 0. Arquitetura do cenário — imagem (.png/.svg) enviada pelo usuário.
     Sem imagem não há slide: o cenário simplesmente começa pela visão geral. */
  function secArquitetura(cen, cfg, idx) {
    if (!cen.arquitetura) return '';
    var id = 's_arq_' + idx;
    var leg = cen.arqLegenda || cen.descricao || '';
      /* Este slide é o único cujo conteúdo é a própria imagem: ganha largura total
         (sem o max-width de 1180px dos demais) e padding lateral reduzido, para o
         diagrama ocupar o máximo possível de tela. */
    return '<section id="' + id + '" class="slide slide-arq"><div class="pad">' +
      '<div class="sec-label">' + esc(cen.nome) + ' — Arquitetura</div>' +
      '<h2>' + esc(cen.arqTitulo || 'Arquitetura do ambiente') + '</h2>' +
      (leg ? '<p class="lead">' + esc(leg) + '</p>' : '') +
      '<div class="arq-box">' +
        '<img class="arq-img" src="' + cen.arquitetura + '" alt="Arquitetura — ' + esc(cen.nome) + '">' +
        '<button class="arq-zoom" type="button" aria-label="Ampliar diagrama">&#10530; Ampliar</button>' +
      '</div>' +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      esc(cen.nome.toUpperCase()) + ' — ARQUITETURA</span></div></section>';
  }

  /* ============================================================
     0b. Fluxo de acesso ao ambiente — SVG gerado a partir dos hosts do JSON.

     Dois desenhos, escolhidos pelo perfil do cenário:
     · farm (AD + TS)  → Local › VPN › DRG › FW › AD › TS › aplicação/banco
     · sem farm        → Local › [MPLS › Equinix] ou [Internet › WAF] ou [VPN] › gateway › cargas

     Regras de gateway, como na OCI:
     · DRG             → termina VPN site-to-site e FastConnect (tráfego privado)
     · Internet Gateway → só tráfego público, que exige WAF publicando
     MPLS/FastConnect e WAF/Load Balancer entram quando o JSON os declara.
     ============================================================ */

  var SVGF = "font-family:var(--font);";

  function txt(x, y, s, o) {
    o = o || {};
    return '<text x="' + x + '" y="' + y + '" text-anchor="' + (o.a || 'middle') +
      '" fill="' + (o.f || '#0C1921') + '" font-size="' + (o.s || 10) +
      '" font-weight="' + (o.w || 400) + '"' + (o.i ? ' font-style="italic"' : '') + '>' +
      esc(s) + '</text>';
  }
  function caixa(x, y, w, h, o) {
    o = o || {};
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
      /* cantos quase retos, como nos diagramas de arquitetura da OCI: os
         contêineres (região, VCN, subnets) levam um raio pequeno; as caixas
         de recurso, ainda menor */
      '" rx="' + (o.r ? 4 : 2) + '" fill="' + (o.fill || '#FFFFFF') +
      '" stroke="' + (o.stroke || '#204294') + '" stroke-width="' + (o.sw || 1.2) + '"' +
      (o.dash ? ' stroke-dasharray="' + o.dash + '"' : '') + '/>';
  }
  /* Largura média de um caractere em relação ao corpo da fonte (Gotham):
     o negrito em caixa alta dos nomes de host é mais largo que o texto
     regular da especificação. Estimativa conservadora — sobra folga em vez
     de vazar. */
  var CH_B = 0.68, CH_R = 0.58;

  /* corta o texto com reticências para caber em `max` caracteres */
  function cortar(s, max) {
    return s.length <= max ? s : s.slice(0, Math.max(1, max - 1)) + '…';
  }

  /* Divide um nome longo em duas linhas no hífen (ou espaço) mais próximo do
     meio, mantendo o separador no fim da primeira linha. Sem separador, não
     há quebra natural e devolve null. */
  function partirNome(s) {
    var meio = s.length / 2, melhor = -1;
    for (var i = 1; i < s.length - 1; i++) {
      if ((s[i] === '-' || s[i] === ' ' || s[i] === '_' || s[i] === '.') &&
          (melhor < 0 || Math.abs(i - meio) < Math.abs(melhor - meio))) melhor = i;
    }
    if (melhor < 0) return null;
    var corte = s[melhor] === ' ' ? melhor : melhor + 1;
    return [s.slice(0, corte).trim(), s.slice(corte).trim()];
  }

  /* caixa de host: nome em cima, especificação embaixo. Nada sai do card:
     1) a fonte do nome encolhe até caber (mínimo 7.5);
     2) não cabendo, o nome quebra em duas linhas no hífen mais central;
     3) ainda assim longo demais, é cortado com reticências.
     A especificação segue a mesma regra de encolher e cortar. Quando o nome
     é alterado, o original vai num <title> (tooltip ao passar o mouse). */
  function noHost(x, y, w, h, nome, spec, o) {
    o = o || {};
    nome = String(nome == null ? '' : nome);
    spec = spec ? String(spec) : '';
    var cx = x + w / 2, util = w - 12, ts = o.ts || 10, MIN = 7.5;
    var cabe = function (s, k) { return util / Math.max(1, s.length * k); };
    var corN = { w: 700, f: o.tf || '#0C1921' };
    var out = [caixa(x, y, w, h, o)], mudou = false;

    var s1 = Math.min(ts, cabe(nome, CH_B));
    var yNome = y + (spec ? h / 2 - 2 : h / 2 + 4);
    if (s1 >= MIN) {
      out.push(txt(cx, yNome, nome, Object.assign({ s: +s1.toFixed(2) }, corN)));
    } else {
      var pt = partirNome(nome);
      var s2 = pt ? Math.min(ts, 8.5, cabe(pt[0], CH_B), cabe(pt[1], CH_B)) : 0;
      /* duas linhas só se couberem também na altura do card */
      var altura = spec ? h - 22 : h - 8;
      if (pt && s2 >= 6.5 && s2 * 2.3 <= altura) {
        var y2 = yNome - s2 * 0.55;
        out.push(txt(cx, y2, pt[0], Object.assign({ s: +s2.toFixed(2) }, corN)));
        out.push(txt(cx, y2 + s2 * 1.15, pt[1], Object.assign({ s: +s2.toFixed(2) }, corN)));
        if (spec) yNome = y2 + s2 * 1.15;
      } else {
        out.push(txt(cx, yNome, cortar(nome, Math.floor(util / (MIN * CH_B))),
                     Object.assign({ s: MIN }, corN)));
      }
      mudou = true;
    }
    if (spec) {
      var ss = Math.min(8.5, cabe(spec, CH_R)), sp = spec;
      if (ss < 6.5) { ss = 6.5; sp = cortar(spec, Math.floor(util / (6.5 * CH_R))); mudou = true; }
      out.push(txt(cx, Math.max(y + h / 2 + 15, yNome + 13), sp, { s: +ss.toFixed(2), f: o.sf || '#3F4E59' }));
    }
    return mudou
      ? '<g><title>' + esc(nome + (spec ? ' — ' + spec : '')) + '</title>' + out.join('') + '</g>'
      : out.join('');
  }
  function seta(x1, y1, x2, y2, cls, mk) {
    return '<line class="flow' + (cls ? ' ' + cls : '') + '" x1="' + x1 + '" y1="' + y1 +
      '" x2="' + x2 + '" y2="' + y2 + '" marker-end="url(#' + (mk || 'fxar') + ')"/>';
  }
  /* Gateway como nos diagramas da OCI: ícone redondo sobre a borda da VCN
     (ou da região), com o rótulo acima ou abaixo. tipo 'drg' = setas
     convergindo; 'igw' = cruz de rota. O rótulo leva um halo da cor do fundo
     para continuar legível sobre as bordas. */
  function gateway(x, y, tipo, rotulo, sub, emCima) {
    var c = '#204294', s = [];
    s.push('<circle cx="' + x + '" cy="' + y + '" r="11" fill="#FFFFFF" stroke="' + c + '" stroke-width="1.6"/>');
    var p = tipo === 'drg'
      ? 'M' + (x - 7) + ' ' + y + ' H' + (x - 2) + ' M' + (x - 4.5) + ' ' + (y - 2.5) + ' L' + (x - 2) + ' ' + y +
        ' L' + (x - 4.5) + ' ' + (y + 2.5) + ' M' + (x + 7) + ' ' + y + ' H' + (x + 2) + ' M' + (x + 4.5) + ' ' +
        (y - 2.5) + ' L' + (x + 2) + ' ' + y + ' L' + (x + 4.5) + ' ' + (y + 2.5) +
        ' M' + x + ' ' + (y - 6) + ' V' + (y + 6)
      : 'M' + x + ' ' + (y - 7) + ' V' + (y + 7) + ' M' + (x - 7) + ' ' + y + ' H' + (x + 7) +
        ' M' + (x - 2.5) + ' ' + (y - 4.5) + ' L' + x + ' ' + (y - 7) + ' L' + (x + 2.5) + ' ' + (y - 4.5);
    s.push('<path d="' + p + '" fill="none" stroke="' + c + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>');
    var halo = ' style="paint-order:stroke;stroke:#F7F9FD;stroke-width:4px;stroke-linejoin:round"';
    /* emCima === 'dir': rótulo numa linha só, à direita do ícone, logo acima
       da linha que sai dele */
    if (emCima === 'dir') {
      s.push('<text x="' + (x + 16) + '" y="' + (y - 7) + '" text-anchor="start" fill="#204294" font-size="9" font-weight="700"' +
        halo + '>' + esc(rotulo) + (sub ? '<tspan fill="#3F4E59" font-weight="400" font-size="7.5"> · ' + esc(sub) + '</tspan>' : '') +
        '</text>');
      return s.join('');
    }
    var y1 = emCima ? y - (sub ? 26 : 17) : y + 24;
    s.push('<text x="' + x + '" y="' + y1 + '" text-anchor="middle" fill="#204294" font-size="9" font-weight="700"' +
      halo + '>' + esc(rotulo) + '</text>');
    if (sub) s.push('<text x="' + x + '" y="' + (y1 + 10) + '" text-anchor="middle" fill="#3F4E59" font-size="7.5"' +
      halo + '>' + esc(sub) + '</text>');
    return s.join('');
  }

  /* conexão ortogonal: segmentos retos em ângulo reto, passando pelos pontos
     dados — [[x1, y1], [x2, y2], ...] */
  function rota(pts, cls, mk) {
    return '<path class="flow' + (cls ? ' ' + cls : '') + '" fill="none" d="M' +
      pts.map(function (p) { return p[0] + ' ' + p[1]; }).join(' L ') + '"' +
      /* mk === false: trecho que se junta a outra rota, sem seta própria */
      (mk === false ? '' : ' marker-end="url(#' + (mk || 'fxar') + ')"') + '/>';
  }

  function specDe(h) {
    var p = [];
    /* o servidor dedicado se identifica no desenho */
    if (h.bareMetal) p.push('Bare Metal');
    if (h.ocpu) p.push(nf(h.ocpu) + ' OCPU');
    if (h.ram) p.push(nf(h.ram) + ' GB');
    if (h.burstable) p.push('burst ' + h.burstable);
    if (h.janela && h.janela !== '24h') p.push(h.janela);
    return p.join(' · ');
  }
  /* Legenda do firewall: sendo FortiGate licenciado, o bundle diz mais que o
     shape — é ele que define a proteção do perímetro. */
  function fwSpec(h) {
    return h.fortiBundle ? 'FortiGate ' + h.fortiBundle + ' · ' + specDe(h)
                         : h.shape + ' · ' + specDe(h);
  }
  function hostsDo(cen, id) {
    var g = cen.grupos.filter(function (x) { return x.id === id; })[0];
    return g ? g.hosts : [];
  }

  /* Tetos de exibição por bloco do fluxo. Acima deles o desenho cresceria além
     da área útil do slide e cortaria o que vem depois (banco, backup, legenda),
     então mostramos os primeiros e sinalizamos quantos ficaram de fora — a
     relação completa está nos slides "hosts por função" e "hosts detalhados". */
  var LIM = { app: 4, k8s: 3, ts: 4, db: 2 };

  /* rótulo "+N não exibidos", desenhado abaixo do bloco */
  function maisN(total, limite, x, y, largura) {
    if (total <= limite) return '';
    return txt(x, y, '+ ' + (total - limite) + ' host' + (total - limite > 1 ? 's' : '') +
      ' não exibido' + (total - limite > 1 ? 's' : '') + ' — ver relação de hosts',
      { s: 8, f: '#8A6D00', i: true, a: 'middle' });
  }

  /* Ícone do MySQL no desenho, como o da OCI: nuvem, banco (cilindro) e o
     golfinho por cima. Desenhado numa grade de 30x25 e reduzido a 90%;
     cx = centro, top = topo do ícone (~23px de altura). */
  function iconeMySQL(cx, top) {
    var c = '#204294';
    return '<g transform="translate(' + (cx - 15.75) + ' ' + top + ') scale(.9)" stroke-width="1.3">' +
      /* nuvem, parcialmente atrás do cilindro */
      '<path d="M14 24.5 H5.5 a4.2 4.2 0 0 1 -0.6 -8.35 a6 6 0 0 1 11.2 -2.4" fill="#FFFFFF" stroke="' + c +
        '" stroke-linejoin="round" stroke-linecap="round"/>' +
      /* cilindro: corpo, tampa e as duas faixas */
      '<path d="M14 13.5 v9.5 a7.5 2.5 0 0 0 15 0 v-9.5" fill="#FFFFFF" stroke="' + c + '"/>' +
      '<ellipse cx="21.5" cy="13.5" rx="7.5" ry="2.5" fill="#FFFFFF" stroke="' + c + '"/>' +
      '<path d="M14 16.8 a7.5 2.5 0 0 0 15 0 M14 20 a7.5 2.5 0 0 0 15 0" fill="none" stroke="' + c + '"/>' +
      /* golfinho: focinho à esquerda, nadadeiras dorsal e peitoral, cauda */
      '<path d="M5.6 10.4 C 6.4 8.6 8.2 7.2 10 6.4 C 12.4 4.6 15.4 3.8 17.6 3.9 L 19.8 1 L 20.2 4.2 ' +
        'C 23 5 25.2 6.6 26.6 8.4 L 29.4 6.6 L 28.6 10.6 L 26.2 9.6 C 24.6 8.6 22.6 8 20.2 8 ' +
        'C 18 8 16.4 8.4 15.2 9 L 13.6 11.8 L 13.2 9.6 C 11.6 9.6 10.2 9.8 8.8 10.2 C 7.6 10.6 6.4 10.8 5.6 10.4 Z" fill="' + c + '"/>' +
      '</g>';
  }

  /* Ícone do PostgreSQL, no mesmo estilo: a cabeça do elefante (com tromba,
     orelha e olho) atrás do banco. Mesma grade de 30x25 do MySQL. */
  function iconePostgres(cx, top) {
    var c = '#204294';
    return '<g transform="translate(' + (cx - 15.75) + ' ' + top + ') scale(.9)" stroke-width="1.3" stroke="' + c +
        '" stroke-linejoin="round" stroke-linecap="round">' +
      /* cabeça de topo reto e cantos pequenos, como no ícone da OCI */
      '<path d="M14 21 H10 C 8.8 21 8.4 20 8.8 19 C 7.6 18.8 7 17.8 7.2 16.6 C 5.6 15.4 4.6 13.2 4.6 10.6 ' +
        'V 5 C 4.6 3.2 5.8 2 7.6 2 H 18.4 C 20.2 2 21.4 3.2 21.4 5 V 11" fill="#FFFFFF"/>' +
      '<path d="M7.2 16.6 C 6.8 19.4 5.8 21.8 3.6 22.8 C 2.6 23.2 2.4 24.6 3.6 24.7 C 6.8 24.9 8.8 22.6 9.4 19.8" fill="#FFFFFF"/>' +
      '<path d="M14.4 4.6 C 11.8 4.8 10.8 7.4 11.2 10 C 11.6 12.4 12.8 13.6 14 13.6" fill="none"/>' +
      '<circle cx="8" cy="8" r=".9" fill="' + c + '" stroke="none"/>' +
      '<path d="M14 13.5 v9.5 a7.5 2.5 0 0 0 15 0 v-9.5" fill="#FFFFFF"/>' +
      '<ellipse cx="21.5" cy="13.5" rx="7.5" ry="2.5" fill="#FFFFFF"/>' +
      '<path d="M14 16.8 a7.5 2.5 0 0 0 15 0 M14 20 a7.5 2.5 0 0 0 15 0" fill="none"/>' +
      '</g>';
  }

  /* Bancos PaaS do cenário, no formato que o desenho usa. Cada um vira um
     bloco na subnet privada: com HA, os nós aparecem lado a lado, um por
     fault domain, ligados pela replicação; sem HA, o nó único. Abaixo, a
     faixa do recurso que acompanha o banco (HeatWave Cluster no MySQL,
     Database Optimized Storage no PostgreSQL). */
  function bancosPaaS(cen) {
    var out = [], m = cen.mysql, p = cen.postgres;
    if (m) {
      out.push({ titulo: 'MySQL HeatWave', ha: m.ha, n: m.ha ? 3 : 1, rotulo: 'MYSQL', icone: iconeMySQL,
        papel: function (i) { return i ? 'Secundária' : 'Primária'; }, unico: 'Instância única', spec: m.shape,
        extra: m.heatwave ? 'HeatWave Cluster · ' + nf(m.heatwaveNodes) + (m.heatwaveNodes === 1 ? ' node' : ' nodes') +
          (m.heatwaveShape ? ' ' + m.heatwaveShape : '') + (m.lakehouse ? ' · Lakehouse' : '') : '' });
    }
    if (p) {
      out.push({ titulo: 'PostgreSQL' + (p.nodes > 3 ? ' · ' + p.nodes + ' nós' : ''), ha: p.ha,
        n: Math.max(1, Math.min(p.nodes, 3)), rotulo: 'POSTGRESQL', icone: iconePostgres,
        papel: function (i) { return i ? 'Réplica' : 'Primário'; }, unico: 'Nó único',
        spec: [p.shape, p.ocpuNode ? nf(p.ocpuNode) + ' OCPU' : '', p.ramNode ? nf(p.ramNode) + ' GB' : '']
          .filter(Boolean).join(' · '),
        extra: ['Database Optimized Storage', p.storage ? nf(p.storage) + ' GB' : '', p.tier]
          .filter(Boolean).join(' · ') });
    }
    return out;
  }
  function alturaBanco(o) { return 28 + 66 + (o.extra ? 12 + 30 : 0) + 10; }
  function blocoBanco(o, x, y, w) {
    var s = [], n = o.n, h = alturaBanco(o);
    s.push(caixa(x, y, w, h, { fill: '#F7F9FD', stroke: '#8DB4E8', sw: 1, dash: '4 3', r: 8 }));
    s.push(txt(x + w / 2, y + 18, o.titulo + (o.ha ? ' — High Availability' : ''),
      { f: '#204294', s: 8.5, w: 700 }));
    /* GI: corredor entre as instâncias, onde corre a seta de replicação */
    var GI = 20, iw = (w - 16 - (n - 1) * GI) / n, by = y + 28;
    for (var i = 0; i < n; i++) {
      var bx = x + 8 + i * (iw + GI), cx = bx + iw / 2;
      s.push(caixa(bx, by, iw, 66, { stroke: i ? '#204294' : '#00B0EA', sw: i ? 1.2 : 1.8 }));
      s.push(o.icone(cx, by + 6));
      s.push(txt(cx, by + 42, o.rotulo, { s: 9, w: 700 }));
      s.push(txt(cx, by + 52, o.ha ? o.papel(i) + ' · FD ' + (i + 1) : o.unico,
        { s: 7.5, f: i ? '#3F4E59' : '#00B0EA', w: i ? 400 : 700 }));
      /* a especificação cabe na caixa: a fonte encolhe nas caixas estreitas
         (largura média de um caractere ≈ 0,58 do corpo, com 8px de folga) */
      s.push(txt(cx, by + 61, o.spec, { s: Math.max(5.5, Math.min(7, (iw - 8) / (o.spec.length * 0.58))), f: '#3F4E59' }));
      /* replicação a partir do primário */
      if (i) s.push('<line class="flow rep" x1="' + (bx - GI + 3) + '" y1="' + (by + 33) + '" x2="' + (bx - 3) +
                    '" y2="' + (by + 33) + '" marker-end="url(#fxarb)"/>');
    }
    if (o.extra) {
      var hy = by + 78;
      s.push(caixa(x + 8, hy, w - 16, 30, { fill: '#E6F7FD', stroke: '#00B0EA', sw: 1.2 }));
      s.push(txt(x + w / 2, hy + 19, o.extra, { s: 8.5, w: 700, f: '#204294' }));
    }
    return s.join('');
  }
  /* o backup dos bancos PaaS também vai para o Object Storage */
  function temBackup(cen) {
    var m = cen.mysql, p = cen.postgres;
    return !!(cen.totais.object || (m && (m.backup || m.object)) || (p && (p.object || p.retencao)));
  }

  var FLUXO_CSS =
    '<style>' +
    '@keyframes fxdash{to{stroke-dashoffset:-24;}}' +
    '@keyframes fxpulse{0%,100%{opacity:.25}50%{opacity:.7}}' +
    '.fx .flow{stroke:#185FA5;stroke-width:2;fill:none;stroke-dasharray:6 6;}' +
    '.fx .flow.cy{stroke:#00B0EA;stroke-width:2.4;}' +
    '.fx .flow.rep{stroke:#6B7A8C;stroke-width:2.2;stroke-dasharray:2 8;stroke-linecap:round;}' +
    '.fx .flow.bkp{stroke:#6B7A8C;stroke-width:2.2;stroke-dasharray:2 8;stroke-linecap:round;}' +
    '.fx .fwring{fill:none;stroke:#00B0EA;stroke-width:2;opacity:.35;}' +
    '@media (prefers-reduced-motion: no-preference){' +
    ' .fx .flow{animation:fxdash 1s linear infinite;}' +
    ' .fx .flow.rep{animation:fxdash 1.1s linear infinite;}' +
    ' .fx .fwring{animation:fxpulse 2.2s ease-in-out infinite;}}' +
    '</style>';

  var FLUXO_DEFS =
    '<defs>' +
    '<marker id="fxar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
    '<path d="M1 1L8 5L1 9" fill="none" stroke="#185FA5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker>' +
    '<marker id="fxarc" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
    '<path d="M1 1L8 5L1 9" fill="none" stroke="#00B0EA" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker>' +
    '<marker id="fxarb" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
    '<path d="M1 1L8 5L1 9" fill="none" stroke="#6B7A8C" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker>' +
    '</defs>';

  /* ---- desenho A: com farm AD + TS (acesso publicado) ---- */
  function svgFarm(cen) {
    var ts = hostsDo(cen, 'ts'), ad = hostsDo(cen, 'ad'),
        fw = hostsDo(cen, 'net'), db = hostsDo(cen, 'db'),
        /* Host sem função reconhecida pelo nome (ex.: AXIS-REPLICA) cai em
           "out"; sem isso ele sumiria do desenho. Vai para a subnet de
           aplicação, como no desenho sem farm. */
        app = hostsDo(cen, 'app').concat(hostsDo(cen, 'out'));
    var s = ['<svg class="fx" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 650" ' +
             'style="width:100%;display:block;margin:18px auto 0;' + SVGF + '">', FLUXO_DEFS];

    /* origem: local */
    s.push(caixa(20, 170, 170, 210, { fill: '#F7F9FD', stroke: '#B5D4F4', sw: 1, r: 10 }));
    s.push(txt(105, 196, 'AMBIENTE LOCAL', { f: '#204294', s: 10.5, w: 700 }));
    ['Matriz', 'Unidades', 'Usuários remotos'].forEach(function (n, i) {
      s.push(noHost(38, 210 + i * 56, 134, 46, n, '', { ts: 10.5 }));
    });
    var c = cen.conectividade;

    /* Rotas de entrada. As sessões TSPlus são publicadas e entram pela
       internet; a VPN site-to-site atende a administração. Havendo
       FastConnect, ele é uma terceira via — o link privado que leva a matriz e
       as unidades à região sem passar pela internet — e as três convivem: o
       usuário remoto continua chegando pela internet publicada, enquanto o
       tráfego corporativo usa o link dedicado. */
    if (c.fastconnect) {
      /* Três rotas: internet publicada, link privado e VPN. */
      s.push(seta(192, 190, 220, 190));
      s.push(seta(192, 276, 220, 276, 'cy', 'fxarc'));
      s.push(seta(192, 358, 220, 358, 'cy', 'fxarc'));

      s.push(caixa(224, 162, 132, 56));
      s.push(txt(290, 186, 'Internet', { s: 11, w: 700 }));
      s.push(txt(290, 204, 'sessões publicadas', { s: 8, f: '#3F4E59' }));

      /* O FastConnect é o link privado; o MPLS é a malha que leva as unidades
         até o ponto de presença de interconexão. */
      s.push(caixa(224, 248, 132, 56, { stroke: '#00B0EA', sw: 1.6 }));
      s.push(txt(290, 270, 'FASTCONNECT', { f: '#00B0EA', s: 10, w: 700 }));
      s.push(txt(290, 288, c.mpls ? 'MPLS · link privado' : 'link privado dedicado',
        { s: 8, f: '#3F4E59' }));

      s.push(caixa(224, 330, 132, 56, { stroke: '#00B0EA', sw: 1.6 }));
      s.push(txt(290, 352, 'VPN', { s: 11, w: 700 }));
      s.push(txt(290, 370, 'IPsec / SSL · administração', { s: 7, f: '#3F4E59' }));
    } else {
      s.push(seta(192, 209, 220, 209));
      s.push(seta(192, 331, 220, 331, 'cy', 'fxarc'));

      /* Duas rotas: as sessões TSPlus são publicadas e entram pela internet;
         a VPN site-to-site é obrigatória em todos os cenários e atende a
         administração e a integração com o ambiente local. */
      s.push(caixa(224, 180, 132, 58));
      s.push(txt(290, 204, 'Internet', { s: 11, w: 700 }));
      s.push(txt(290, 222, 'sessões publicadas', { s: 8, f: '#3F4E59' }));

      s.push(caixa(224, 302, 132, 58, { stroke: '#00B0EA', sw: 1.6 }));
      s.push(txt(290, 326, 'VPN', { s: 11, w: 700 }));
      s.push(txt(290, 344, 'IPsec / SSL · administração', { s: 7, f: '#3F4E59' }));
    }

    /* região OCI — a altura acompanha a coluna mais alta (farm ou cargas) */
    var pub = cen.tsPublicados.length ? cen.tsPublicados : ts;
    /* Um APP com usuários já aparece como terminal service publicado; não se
       repete na subnet de aplicação. */
    app = app.filter(function (h) { return pub.indexOf(h) < 0; });
    var nPubT = pub.length;
    var nPub = Math.min(nPubT, LIM.ts);
    var hFarm = (cen.adFarm ? 428 : 292) + Math.max(100, 40 + nPub * 66) +
                (nPubT > LIM.ts ? 14 : 0) + (cen.totais.usuarios ? 28 : 10);
    var nAppV = Math.min(app.length, LIM.app);
    var ah = app.length ? Math.max(90, 40 + Math.ceil(nAppV / 2) * 70) +
                          (app.length > LIM.app ? 14 : 0) : 0;
    var paas = bancosPaaS(cen), my = paas.length > 0;
    var hApp = 146 + (app.length ? ah + ((db.length || my) ? 26 : 0) : 0) +
               (db.length ? Math.min(db.length, LIM.db) * 70 +
                 (db.length > LIM.db ? 14 : 0) : 0) +
               paas.reduce(function (a, o, i) {
                 return a + alturaBanco(o) + ((i || db.length) ? 30 : 0);
               }, 0) +
               (temBackup(cen) ? ((app.length || db.length || my) ? 104 : 70) : 0);
    var regH = Math.max(hFarm, hApp) + 20 - 36;
    s.push(caixa(386, 36, 590, regH, { fill: '#F7F9FD', stroke: '#B5D4F4', sw: 1, r: 14 }));
    s.push(txt(406, 60, 'OCI — REGIÃO SA-SAOPAULO-1', { a: 'start', f: '#204294', s: 11, w: 700 }));
    if (c.fastconnect) {
      /* Internet → Internet Gateway; FastConnect e VPN → DRG, que é onde todo
         tráfego privado termina. */
      /* FastConnect e VPN terminam os dois no DRG: sobem por um tronco só */
      s.push(rota([[358, 190], [362, 190], [362, 92], [373, 92]]));
      s.push(rota([[358, 276], [369, 276]], 'cy', false));
      s.push(rota([[358, 358], [369, 358], [369, 142], [373, 142]], 'cy', 'fxarc'));
    } else {
      s.push(rota([[358, 209], [362, 209], [362, 92], [373, 92]]));
      s.push(rota([[358, 331], [369, 331], [369, 142], [373, 142]], 'cy', 'fxarc'));
    }

    /* Dois gateways: Internet Gateway para as sessões publicadas e DRG para o
       tráfego privado — cada tipo de tráfego entra pelo recurso que lhe
       corresponde. Com FastConnect, o DRG termina os dois circuitos privados. */
    /* ícones sobre a borda da região, com linhas retas até o firewall */
    s.push(rota([[397, 92], [482, 92], [482, 176]]));
    s.push(rota([[397, 142], [510, 142], [510, 176]], 'cy', 'fxarc'));
    s.push(gateway(386, 92, 'igw', 'Internet Gateway', '', 'dir'));
    s.push(gateway(386, 142, 'drg', 'DRG', c.fastconnect ? 'FastConnect + VPN' : 'VPN site-to-site', 'dir'));

    /* Firewall na SUBNET PÚBLICA: é ele que recebe o tráfego de entrada,
       então precisa de interface com rota para o gateway. */
    var f0 = fw[0];
    s.push(caixa(396, 180, 200, 86, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 8 }));
    s.push(txt(496, 198, 'SUBNET PÚBLICA', { f: '#204294', s: 8.5, w: 700 }));
    s.push('<rect class="fwring" x="406" y="206" width="180" height="52" rx="3"/>');
    s.push(noHost(410, 210, 172, 44, f0 ? f0.nome : 'Firewall',
      f0 ? fwSpec(f0) : 'perímetro', { stroke: '#00B0EA', sw: 1.8, ts: 10 }));
    s.push(seta(495, 266, 495, 288));

    /* AD com usuários de TSPlus acumula o papel de Balancer/Farm e servidor de
       arquivos: distribui as sessões entre os servidores de TS. Sem esse AD, os
       terminal services recebem as sessões diretamente. */
    var a0 = cen.adFarm;
    var yTs = 292;
    if (a0) {
      s.push(caixa(402, 292, 190, 110, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 10 }));
      s.push(txt(497, 310, 'SUBNET PRIVADA — BALANCER / FARM', { f: '#204294', s: 8, w: 700 }));
      s.push(noHost(416, 322, 162, 58, a0.nome,
        'AD · balancer · arquivos', { ts: 10, stroke: '#00B0EA', sw: 1.5 }));
      s.push(txt(497, 392, specDe(a0), { s: 8, f: '#3F4E59' }));
      s.push(seta(497, 402, 497, 424));
      yTs = 428;
    }

    /* servidores de terminal service, na subnet privada */
    var nPubV = Math.min(pub.length, LIM.ts);
    var fh = Math.max(100, 40 + nPubV * 66) + (pub.length > LIM.ts ? 14 : 0);
    s.push(caixa(402, yTs, 190, fh, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 10 }));
    s.push(txt(497, yTs + 20, 'SUBNET PRIVADA — TERMINAL SERVICE', { f: '#204294', s: 7.5, w: 700 }));
    pub.slice(0, nPubV).forEach(function (h, i) {
      s.push(noHost(416, yTs + 34 + i * 66, 162, 54, h.nome, specDe(h), { ts: 9.5 }));
    });
    var yAposTs = yTs + 34 + nPubV * 66;
    if (pub.length > LIM.ts) {
      s.push(maisN(pub.length, LIM.ts, 497, yAposTs + 10));
      yAposTs += 14;
    }
    var sess = cen.totais.usuarios;
    if (sess) s.push(txt(497, yAposTs + 18, 'TSPlus · até ' + nf(sess) + ' sessões',
      { f: '#00B0EA', s: 9.5, w: 700 }));

    /* subnet privada: aplicação — só existe no desenho se houver servidor
       além dos já publicados como terminal service */
    var yDest = null;
    if (app.length) {
      s.push(caixa(616, 146, 344, ah, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 10 }));
      s.push(txt(788, 166, 'SUBNET PRIVADA — APLICAÇÃO', { f: '#204294', s: 8.5, w: 700 }));
      app.slice(0, nAppV).forEach(function (h, i) {
        var x = 632 + (i % 2) * 162, y = 182 + Math.floor(i / 2) * 70;
        s.push(noHost(x, y, 150, 54, h.nome, specDe(h), { ts: 9.5 }));
      });
      if (app.length > LIM.app) {
        s.push(maisN(app.length, LIM.app, 788, 182 + Math.ceil(nAppV / 2) * 70 + 10));
      }
      s.push(rota([[594, yTs + 44], [604, yTs + 44], [604, 216], [612, 216]], 'cy', 'fxarc'));
    } else if (db.length || my) {
      /* sem aplicação à parte, o terminal service fala direto com o banco */
      yDest = 176;
    }

    /* banco */
    var yb = app.length ? 146 + ah + 26 : 146;
    /* TS → banco, quando não há subnet de aplicação no meio */
    var tsBanco = function () {
      return rota([[594, yTs + 44], [610, yTs + 44], [610, yDest], [628, yDest]], 'cy', 'fxarc');
    };
    if (my && !db.length) {
      if (app.length) s.push(seta(788, 146 + ah, 788, yb - 4));
      else s.push(tsBanco());
    }
    if (db.length) {
      if (app.length) s.push(seta(788, 146 + ah, 788, yb - 4));
      else s.push(tsBanco());
      var nDbV = Math.min(db.length, LIM.db);
      db.slice(0, nDbV).forEach(function (h, i) {
        s.push(noHost(632, yb + i * 70, 312, 60, h.nome,
          (h.dbVersao || 'Banco de dados') + ' · ' + specDe(h) +
          (h.dataStorage ? ' · ' + nf(h.dataStorage) + ' GB' : ''), { sw: 1.4, ts: 11 }));
      });
      yb += nDbV * 70;
      if (db.length > LIM.db) { s.push(maisN(db.length, LIM.db, 788, yb + 10)); yb += 14; }
    }
    /* bancos PaaS (MySQL, PostgreSQL) na subnet privada, abaixo do banco em VM */
    paas.forEach(function (o, i) {
      if (i || db.length) { s.push(seta(788, yb + 4, 788, yb + 26)); yb += 30; }
      s.push(blocoBanco(o, 632, yb, 312));
      yb += alturaBanco(o);
    });
    /* backup */
    if (temBackup(cen)) {
      if (app.length || db.length || my) {
        s.push('<line class="flow rep" x1="788" y1="' + (yb + 4) + '" x2="788" y2="' + (yb + 26) +
               '" marker-end="url(#fxarb)"/>');
        yb += 4;
      } else {
        yb -= 26;
      }
      /* Só o nome do serviço: volume e retenção saem do dimensionamento e já
         estão nas tabelas — no desenho, o que importa é que o backup existe e
         para onde ele vai. */
      s.push(caixa(632, yb + 26, 312, 44, { fill: '#E8EDF7', dash: '5 3', sw: 1 }));
      s.push(txt(788, yb + 53, 'Object Storage', { f: '#204294', s: 10.5, w: 700 }));
    }

    /* legenda, abaixo do retângulo da região */
    var yl = 36 + regH + 22;
    s.push('<line class="flow" x1="396" y1="' + yl + '" x2="430" y2="' + yl + '"/>');
    s.push(txt(438, yl + 4, 'acesso de usuário', { a: 'start', s: 9, f: '#3F4E59' }));
    s.push('<line class="flow cy" x1="556" y1="' + yl + '" x2="590" y2="' + yl + '"/>');
    s.push(txt(598, yl + 4, 'acesso administrativo', { a: 'start', s: 9, f: '#3F4E59' }));
    s.push('<line class="flow bkp" x1="736" y1="' + yl + '" x2="770" y2="' + yl + '"/>');
    s.push(txt(778, yl + 4, 'backup / retenção', { a: 'start', s: 9, f: '#3F4E59' }));

    s.push('</svg>');
    /* o viewBox acompanha a altura real do desenho */
    return s.join('\n').replace('viewBox="0 0 1000 650"', 'viewBox="0 0 1000 ' + (yl + 22) + '"');
  }

  /* ---- desenho B: sem farm (acesso direto às cargas) ---- */
  function svgDireto(cen) {
    var c = cen.conectividade;
    var fw = hostsDo(cen, 'net'), db = hostsDo(cen, 'db'),
        app = hostsDo(cen, 'app').concat(hostsDo(cen, 'ad')).concat(hostsDo(cen, 'out'));
    var s = ['<svg class="fx" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600" ' +
             'style="width:100%;display:block;margin:18px auto 0;' + SVGF + '">', FLUXO_DEFS];

    /* Geometria do topo. Os gateways ficam sobre a borda esquerda da VCN, na
       altura do firewall — como nos diagramas da OCI —, e cada rota chega a
       eles em linha reta. VY = topo da VCN; yPub = topo da subnet pública. */
    var VY = 70, yPub = VY + 34;
    /* com WAF há dois gateways (IGW em cima, DRG embaixo), ambos entrando no
       firewall; sem WAF, só o DRG, no centro do firewall */
    var yIG = yPub + 36, yDR = c.waf ? yPub + 62 : yPub + 49;
    /* com WAF, a VPN fica numa faixa abaixo da internet publicada */
    var yV = c.waf ? yIG + 120 : yDR;
    var yc = c.waf ? (yIG + yV) / 2 : yDR;

    /* origem */
    s.push(caixa(16, yc - 95, 150, 190, { fill: '#F7F9FD', stroke: '#B5D4F4', sw: 1, r: 10 }));
    s.push(txt(91, yc - 70, 'AMBIENTE LOCAL', { f: '#204294', s: 10, w: 700 }));
    ['Matriz', 'Unidades', 'Usuários'].forEach(function (n, i) {
      s.push(noHost(32, yc - 57 + i * 50, 118, 42, n, '', { ts: 10 }));
    });

    /* Trânsito, como no modelo: Local → MPLS → Equinix Fabric → DRG.
       O FastConnect é serviço da OCI, não um nó do caminho — entra como rótulo
       do link que sai do ponto de presença até a região. */
    var x = 196;
    /* rotas que entram na região: desenhadas depois dela, senão o fundo da
       região cobre o trecho final da linha */
    var tarde = [];
    var xGw = 576;   /* borda esquerda da VCN, onde ficam os gateways */

    if (c.mpls) {
      /* as três origens convergem num barramento antes do MPLS */
      [yc - 36, yc + 14, yc + 64].forEach(function (y) {
        s.push(rota([[168, y], [182, y], [182, yc], [196, yc]]));
      });
      s.push(caixa(200, yc - 30, 112, 60));
      s.push(txt(256, yc - 6, 'MPLS', { s: 11, w: 700 }));
      s.push(txt(256, yc + 12, c.mplsDeclarado ? 'malha privada' : 'junto à operadora',
        { s: 8.5, f: '#3F4E59' }));
      if (c.fastconnect) s.push(seta(314, yc, 344, yc));
      x = 348;
    }
    if (c.fastconnect) {
      /* ponto de presença de interconexão — o Equinix Fabric é exemplo de rota */
      s.push(caixa(x, yc - 62, 126, 124, { sw: 1.6, r: 10 }));
      s.push(txt(x + 63, yc - 16, 'EQUINIX', { s: 13, w: 900 }));
      s.push(txt(x + 63, yc + 4, 'FABRIC', { s: 13, w: 900 }));
      s.push(txt(x + 63, yc + 24, 'interconexão privada', { s: 8.5, f: '#3F4E59' }));
      s.push(txt(x + 63, yc + 44, 'exemplo de rota', { s: 8, f: '#8A6D00', i: true }));
      /* o link até a região é o FastConnect */
      tarde.push(seta(x + 126, yDR, xGw - 13, yDR, 'cy', 'fxarc'));
      s.push(txt(x + 63, yc + 88, 'FASTCONNECT', { f: '#00B0EA', s: 10, w: 700 }));
      s.push(txt(x + 63, yc + 104, '1 Gbps dedicado até a OCI', { s: 8.5, f: '#3F4E59' }));
    } else if (c.mpls) {
      /* MPLS sem FastConnect: a malha entra direto no gateway da região */
      tarde.push(seta(312, yDR, xGw - 13, yDR));
    } else if (c.waf) {
      /* Publicar na internet exige WAF: o tráfego externo entra pela borda da
         OCI (WAF, serviço de edge) e o acesso administrativo segue por VPN. */
      s.push(seta(168, yIG, 192, yIG));
      s.push(seta(168, yV, 192, yV, 'cy', 'fxarc'));

      s.push(caixa(x, yIG - 30, 140, 60, { fill: '#F7F9FD' }));
      s.push(txt(x + 70, yIG - 6, 'Internet', { s: 11, w: 700 }));
      s.push(txt(x + 70, yIG + 12, 'usuários e clientes', { s: 8.5, f: '#3F4E59' }));
      /* a rota publicada entra pelo WAF, não direto no gateway */
      s.push(seta(x + 140, yIG, 380, yIG));

      s.push(caixa(x, yV - 30, 140, 60, { fill: '#F7F9FD', stroke: '#00B0EA', sw: 1.6 }));
      s.push(txt(x + 70, yV - 6, 'VPN', { s: 11, w: 700 }));
      s.push(txt(x + 70, yV + 12, 'IPsec / SSL · administração', { s: 7.5, f: '#3F4E59' }));
      /* a VPN termina no DRG, não no Internet Gateway: sobe pelo corredor
         entre o WAF e a região e entra reta no DRG */
      tarde.push(rota([[x + 140, yV], [548, yV], [548, yDR], [xGw - 13, yDR]], 'cy', 'fxarc'));
    } else {
      /* Sem WAF não há publicação na internet: o único acesso é por VPN. */
      s.push(seta(168, yDR, 192, yDR, 'cy', 'fxarc'));
      s.push(caixa(x, yDR - 31, 140, 62, { fill: '#F7F9FD', stroke: '#00B0EA', sw: 1.6 }));
      s.push(txt(x + 70, yDR - 7, 'VPN', { s: 11, w: 700 }));
      s.push(txt(x + 70, yDR + 11, 'IPsec / SSL', { s: 8.5, f: '#3F4E59' }));
      tarde.push(seta(x + 140, yDR, xGw - 13, yDR, 'cy', 'fxarc'));
    }

    /* região OCI — altura calculada a partir das cargas desenhadas dentro dela */
    /* altura: VCN (192) + subnet pública + subnet privada + object storage */
    var k8s = hostsDo(cen, 'k8s');
    var okeGrupos = [];
    k8s.forEach(function (h) {
      var prefixo = String(h.nome).split(/-OKE-\d+/i)[0]
        .replace(/^.*—\s*/, '').trim() || 'OKE';
      var grupo = okeGrupos.filter(function (g) { return g.nome === prefixo; })[0];
      if (!grupo) { grupo = { nome: prefixo, hosts: [] }; okeGrupos.push(grupo); }
      grupo.hosts.push(h);
    });
    /* Só o firewall na VCN (ex.: appliance FortiGate sozinho no sizing): não
       há cargas para a subnet privada, que não é desenhada. */
    var paas = bancosPaaS(cen);

    /* Espaçamento. SP é o corredor entre dois itens empilhados — é ali que
       corre a seta, então ele precisa ser folgado o bastante para a seta não
       encostar nas caixas. GS separa as duas subnets. */
    var SP = 30, GS = 30;

    /* Cargas da subnet privada, de cima para baixo. Cada seção sabe a própria
       altura e se desenha a partir de um y; assim a altura da subnet e o
       desenho saem da mesma conta. */
    var secs = [];
    if (app.length) {
      var nApp = Math.min(app.length, LIM.app);
      secs.push({ h: Math.ceil(nApp / 2) * 68 - 14 + (app.length > LIM.app ? 14 : 0), draw: function (y) {
        /* com uma única aplicação a caixa ocupa a linha inteira, para não ficar
           uma meia-coluna solta */
        if (app.length === 1) {
          s.push(noHost(620, y, 296, 54, app[0].nome, specDe(app[0]), { ts: 10 }));
        } else {
          app.slice(0, nApp).forEach(function (h, i) {
            s.push(noHost(600 + (i % 2) * 172, y + Math.floor(i / 2) * 68, 164, 54, h.nome, specDe(h), { ts: 9.5 }));
          });
        }
        if (app.length > LIM.app) s.push(maisN(app.length, LIM.app, 768, y + Math.ceil(nApp / 2) * 68 - 2));
      } });
    }
    /* Cada grupo A/B de OKE vira um card próprio; mostrar todos os nós em um
       único card fazia os nomes longos vazarem para fora das caixas. */
    okeGrupos.forEach(function (grupo) {
      secs.push({ h: 74, draw: function (y) {
        var nK = Math.min(grupo.hosts.length, LIM.k8s);
        s.push(caixa(600, y, 336, 74, { fill: '#F7F9FD', stroke: '#8DB4E8', sw: 1, dash: '4 3', r: 8 }));
        s.push(txt(768, y + 18, 'OKE — ' + grupo.nome + ' · ' + grupo.hosts.length + ' nodes',
          { f: '#204294', s: 8.5, w: 700 }));
        grupo.hosts.slice(0, nK).forEach(function (h, i) {
          var w = nK > 1 ? 104 : 196;
          var nome = String(h.nome).replace(/^.*—\s*/, '');
          if (nome.length > 15) nome = nome.slice(-15);
          s.push(noHost(610 + i * (w + 8), y + 26, w, 38, nome, specDe(h), { ts: 8.5 }));
        });
      } });
    });
    if (db.length) {
      var nDb = Math.min(db.length, LIM.db);
      secs.push({ h: nDb * 70 - 12 + (db.length > LIM.db ? 14 : 0), draw: function (y) {
        db.slice(0, nDb).forEach(function (h, i) {
          s.push(noHost(600, y + i * 70, 336, 58, h.nome,
            (h.dbVersao || 'Banco de dados') + ' · ' + specDe(h) +
            (h.dataStorage ? ' · ' + nf(h.dataStorage) + ' GB' : ''), { sw: 1.4, ts: 10.5 }));
        });
        if (db.length > LIM.db) s.push(maisN(db.length, LIM.db, 768, y + nDb * 70));
      } });
    }
    /* bancos PaaS (MySQL, PostgreSQL), abaixo das demais cargas */
    paas.forEach(function (o) {
      secs.push({ h: alturaBanco(o), draw: function (y) { s.push(blocoBanco(o, 600, y, 336)); } });
    });
    var temCargas = secs.length > 0;

    /* alturas: subnet pública (firewall e, havendo, o Load Balancer abaixo
       dele), subnet privada (rótulo + seções + corredores) e a VCN, com uma
       margem interna embaixo */
    var hPub = c.loadbalancer ? 72 + SP + 50 + 18 : 94;
    var hPriv = 30 + secs.reduce(function (a, x) { return a + x.h; }, 0) +
                SP * Math.max(0, secs.length - 1) + 16;
    var vh = 34 + hPub + (temCargas ? GS + hPriv : 0) + 12;
    var hBkp = temBackup(cen) ? 26 + 42 : 0;
    /* a região cobre a VCN, o Object Storage e, no mínimo, o ambiente local */
    var regH2 = Math.max(yc + 95 - 30 + 10, VY + vh + hBkp + 18 - 30);
    s.push(caixa(560, 30, 416, regH2, { fill: '#F7F9FD', stroke: '#B5D4F4', sw: 1, r: 14 }));
    s.push(txt(580, 54, 'OCI — REGIÃO SA-SAOPAULO-1', { a: 'start', f: '#204294', s: 11, w: 700 }));

    /* WAF: serviço de edge da OCI, fica ANTES da região — filtra o tráfego
       publicado antes de ele chegar ao gateway. Por isso é desenhado na borda,
       fora do retângulo da VCN. */
    if (c.waf) {
      var wafDet = [];
      if (c.wafBot) wafDet.push('Bot Management');
      if (c.wafCert) wafDet.push('certificado');
      s.push(caixa(382, yIG - 31, 150, 62, { fill: '#FFFFFF', stroke: '#00B0EA', sw: 1.8, r: 8 }));
      s.push(txt(457, yIG - 7, 'WAF', { s: 12, w: 900, f: '#0C1921' }));
      s.push(txt(457, yIG + 9, 'proteção de borda', { s: 8, f: '#3F4E59' }));
      if (wafDet.length) s.push(txt(457, yIG + 23, wafDet.join(' · '), { s: 7.5, f: '#3F4E59' }));
      tarde.push(seta(532, yIG, xGw - 13, yIG));
    }

    /* VCN dividida em duas subnets, como na OCI:
       · pública  — recebe o tráfego de entrada: firewall e Load Balancer;
       · privada  — cargas sem rota direta para fora (aplicação, OKE, banco). */
    s.push(caixa(576, VY, 384, vh, { fill: '#EEF3FB', stroke: '#8DB4E8', sw: 1, r: 10 }));
    s.push(txt(596, VY + 22, 'VCN', { a: 'start', f: '#204294', s: 9.5, w: 700 }));

    /* subnet pública */
    s.push(caixa(588, yPub, 360, hPub, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 8 }));
    s.push(txt(768, yPub + 16, 'SUBNET PÚBLICA', { f: '#204294', s: 8.5, w: 700 }));

    var f0 = fw[0];
    s.push('<rect class="fwring" x="672" y="' + (yPub + 22) + '" width="192" height="54" rx="3"/>');
    s.push(noHost(676, yPub + 26, 184, 46, f0 ? f0.nome : 'Firewall',
      f0 ? fwSpec(f0) : 'perímetro', { stroke: '#00B0EA', sw: 1.8, ts: 10 }));

    /* Gateways de entrada, sobre a borda da VCN. Na OCI cada tipo de tráfego
       tem o seu:
       · Internet Gateway — tráfego público (só existe quando há WAF publicando);
       · DRG (Dynamic Routing Gateway) — termina VPN site-to-site e FastConnect.
       Com WAF os dois convivem: publicação pelo IGW, administração pelo DRG.
       De cada gateway, uma linha reta até o firewall. */
    s.push.apply(s, tarde);
    if (c.waf) {
      s.push(seta(xGw + 11, yIG, 672, yIG));
      s.push(gateway(xGw, yIG, 'igw', 'Internet Gateway', '', true));
    }
    s.push(seta(xGw + 11, yDR, 672, yDR, 'cy', 'fxarc'));
    s.push(gateway(xGw, yDR, 'drg', 'DRG', c.fastconnect ? 'FastConnect + VPN' : 'VPN site-to-site', false));

    /* Load Balancer: recebe o tráfego de entrada, então fica na subnet pública */
    if (c.loadbalancer) {
      s.push(seta(768, yPub + 76, 768, yPub + 72 + SP - 4));
      s.push(noHost(620, yPub + 72 + SP, 296, 50, 'Load Balancer',
        c.lbCapacidade ? ('flexível · ' + c.lbCapacidade) : 'distribuição de carga',
        { stroke: '#204294', sw: 1.4, ts: 10.5 }));
    }

    /* subnet privada: seções empilhadas, com uma seta em cada corredor */
    var yPriv = yPub + hPub + GS;
    var y0 = VY + vh;   /* sem cargas, o backup parte da borda da VCN */
    if (temCargas) {
      s.push(seta(768, yPriv - GS + 4, 768, yPriv - 4));
      s.push(caixa(588, yPriv, 360, hPriv, { fill: '#FFFFFF', stroke: '#8DB4E8', sw: 1, dash: '5 3', r: 8 }));
      s.push(txt(768, yPriv + 16, 'SUBNET PRIVADA', { f: '#204294', s: 8.5, w: 700 }));
      var yS = yPriv + 30;
      secs.forEach(function (x, i) {
        if (i) { s.push(seta(768, yS + 4, 768, yS + SP - 4)); yS += SP; }
        x.draw(yS);
        yS += x.h;
      });
      y0 = yS;
    }
    /* Object Storage é serviço regional, fora da VCN */
    if (temBackup(cen)) {
      var yB = VY + vh + 26;
      s.push('<line class="flow rep" x1="768" y1="' + (y0 + 4) + '" x2="768" y2="' + (yB - 4) +
             '" marker-end="url(#fxarb)"/>');
      s.push(caixa(596, yB, 348, 42, { fill: '#E8EDF7', dash: '5 3', sw: 1 }));
      s.push(txt(770, yB + 26, 'Object Storage', { f: '#204294', s: 10, w: 700 }));
    }

    /* legenda: a rota administrativa por VPN só existe quando ela é desenhada */
    var yl2 = 30 + regH2 + 22;
    var lx = 396;
    s.push('<line class="flow" x1="' + lx + '" y1="' + yl2 + '" x2="' + (lx + 34) + '" y2="' + yl2 + '"/>');
    s.push(txt(lx + 42, yl2 + 4, c.waf ? 'tráfego publicado' : 'acesso ao ambiente',
      { a: 'start', s: 9, f: '#3F4E59' }));
    lx = 566;
    if (c.waf || !c.fastconnect) {
      s.push('<line class="flow cy" x1="' + lx + '" y1="' + yl2 + '" x2="' + (lx + 34) + '" y2="' + yl2 + '"/>');
      s.push(txt(lx + 42, yl2 + 4, 'acesso administrativo', { a: 'start', s: 9, f: '#3F4E59' }));
      lx = 746;
    }
    if (temBackup(cen)) {
      s.push('<line class="flow bkp" x1="' + lx + '" y1="' + yl2 + '" x2="' + (lx + 34) + '" y2="' + yl2 + '"/>');
      s.push(txt(lx + 42, yl2 + 4, 'backup / retenção', { a: 'start', s: 9, f: '#3F4E59' }));
    }

    s.push('</svg>');
    return s.join('\n')
      .replace('viewBox="0 0 1000 600"', 'viewBox="0 0 1000 ' + (30 + regH2 + 48) + '"');
  }

  function secFluxo(cen, cfg, idx) {
    if (!cen.hosts.length && !cen.mysql && !cen.postgres) return '';
    var id = 's_flx_' + idx, c = cen.conectividade;
    var ts = hostsDo(cen, 'ts'), ad = hostsDo(cen, 'ad'), fw = hostsDo(cen, 'net');

    /* Frase da via privada, reaproveitada nos textos de TSPlus: havendo
       FastConnect, ele entra como terceira rota ao lado da internet publicada
       e da VPN, e o texto precisa dizer isso — senão o leitor conclui que
       contratou um link que o desenho não usa. */
    var viaPrivada = c.fastconnect
      ? 'Em paralelo, o <strong>FastConnect</strong> ' +
        (c.mpls ? '(alcançado pela malha MPLS) ' : '') +
        'leva o tráfego corporativo por <strong>link privado dedicado</strong>, sem passar pela ' +
        'internet, e a <strong>VPN site-to-site</strong> atende a administração do ambiente.'
      : 'Em paralelo, a VPN site-to-site atende a administração do ambiente.';

    var titulo, lead, nota;
      if (cen.tsplus) {
      var pub = cen.tsPublicados.length ? cen.tsPublicados : ts;
      var nSrv = pub.length;
      if (cen.adFarm) {
        /* AD com usuários de TSPlus = balancer/farm e servidor de arquivos */
        titulo = 'Publicação TSPlus com farm em ' + cen.adFarm.nome;
        lead = 'Matriz, unidades e usuários remotos chegam pela internet e trabalham em sessões ' +
          'publicadas. O <strong>' + esc(cen.adFarm.nome) + '</strong> acumula os papéis de ' +
          '<strong>Active Directory, balancer do farm e servidor de arquivos</strong>, distribuindo ' +
          'as sessões entre os ' + nSrv + ' servidor' + (nSrv > 1 ? 'es' : '') + ' de terminal service. ' +
          viaPrivada;
        nota = 'O percurso do usuário é <strong>Local → Internet → Internet Gateway → Firewall → ' +
          esc(cen.adFarm.nome) + ' (balancer/farm) → Terminal Services</strong>. Como o TSPlus é um ' +
          'serviço <strong>publicado</strong>, as sessões entram pelo <strong>Internet Gateway</strong>. ' +
          (c.fastconnect
            ? 'O <strong>FastConnect</strong> e a <strong>VPN site-to-site</strong> terminam no ' +
              '<strong>DRG</strong>: o link privado carrega o tráfego corporativo' +
              (c.mpls ? ', alcançado pela malha MPLS' : '') +
              ', e a VPN atende a administração e a integração com o ambiente local. '
            : 'Em paralelo, a <strong>VPN site-to-site</strong> termina no <strong>DRG</strong> e atende a ' +
              'administração e a integração com o ambiente local — ela é necessária em qualquer cenário. ') +
          'O perímetro depende do firewall' +
          (fw[0] ? ' <strong>' + esc(fw[0].nome) + '</strong>' : '') +
          (cen.totais.usuarios ? ' e o farm foi dimensionado para <strong>até ' +
            nf(cen.totais.usuarios) + ' sessões</strong>' : '') + '.';
      } else {
        /* sem AD: terminal services recebem as sessões diretamente */
        titulo = 'Publicação TSPlus sem farm';
        lead = 'Matriz, unidades e usuários remotos chegam pela internet e trabalham em sessões ' +
          'publicadas diretamente ' + (nSrv > 1 ? 'nos ' + nSrv + ' servidores' : 'no servidor') +
          ' de terminal service. <strong>Não há servidor de diretório na OCI</strong>, então não ' +
          'existe camada de balancer: cada servidor recebe as sessões diretamente. ' +
          viaPrivada;
        nota = 'O percurso do usuário é <strong>Local → Internet → Internet Gateway → Firewall → ' +
          'Terminal Services</strong>. Como o TSPlus é um serviço <strong>publicado</strong>, as ' +
          'sessões entram pelo <strong>Internet Gateway</strong>; ' +
          (c.fastconnect
            ? 'o <strong>FastConnect</strong> e a <strong>VPN site-to-site</strong> terminam no ' +
              '<strong>DRG</strong>, o primeiro levando o tráfego corporativo por link privado' +
              (c.mpls ? ' sobre a malha MPLS' : '') +
              ' e a segunda atendendo a administração e a integração com o ambiente local. '
            : 'em paralelo, a <strong>VPN site-to-site</strong> termina no <strong>DRG</strong> e ' +
              'atende a administração e a integração com o ambiente local. ') +
          'Sem AD na OCI, a ' +
          'autenticação permanece no ambiente do cliente — <strong>premissa a validar</strong>. ' +
          'O perímetro depende do firewall' +
          (fw[0] ? ' <strong>' + esc(fw[0].nome) + '</strong>' : '') +
          (cen.totais.usuarios ? ' e o dimensionamento prevê <strong>até ' +
            nf(cen.totais.usuarios) + ' sessões</strong>' : '') + '.';
      }
    } else {
      if (c.fastconnect) {
        titulo = 'Acesso privado via MPLS e FastConnect';
        lead = 'As unidades continuam trafegando pelo MPLS que já usam hoje — muda apenas o destino: ' +
          'em vez de terminar na matriz, a malha chega a um ponto de presença habilitado a FastConnect ' +
          '— no desenho, o Equinix Fabric como exemplo de rota. O tráfego não passa pela internet e ' +
          'não há farm de terminal service: o acesso vai direto às cargas na VCN.';
        nota = 'O percurso é <strong>local → MPLS → Equinix Fabric → OCI (DRG)</strong>. O ' +
          '<strong>FastConnect</strong> é o serviço da OCI que entrega o link dedicado a partir do ponto ' +
          'de presença — não é um salto do caminho.' +
          (c.mplsDeclarado ? '' : ' O <strong>MPLS não consta no dimensionamento</strong>: a malha ' +
            'que leva as unidades até o ponto de presença normalmente já existe e é contratada à parte — ' +
            'premissa a validar.') +
          ' O Equinix Fabric no desenho é um exemplo de rota, não a única: a validação é se a operadora ' +
          'atual alcança um ponto de presença habilitado.';
      } else if (c.mpls) {
        titulo = 'Acesso privado via MPLS';
        lead = 'O tráfego chega à OCI pelo MPLS, sem passar pela internet pública. ' +
          'Não há farm de terminal service: o acesso vai direto às cargas na VCN.';
        nota = 'Conectividade privada declarada no dimensionamento: <strong>MPLS</strong>. ' +
          'O tráfego não transita pela internet pública, o que reduz a superfície de exposição.';
      } else if (c.waf) {
        /* com WAF há publicação na internet, protegida na borda */
        titulo = 'Publicação protegida por WAF' + (c.loadbalancer ? ' e Load Balancer' : '');
        lead = 'O tráfego de internet entra pelo <strong>WAF</strong>, que filtra na borda da OCI antes ' +
          'de a requisição alcançar a região' +
          (c.loadbalancer ? ', e o <strong>Load Balancer</strong> distribui o tráfego já filtrado entre ' +
            'as instâncias de backend' : '') +
          '. O acesso administrativo continua por VPN, separado do tráfego publicado.';
        var det = [];
        if (c.wafBot) det.push('Bot Management');
        if (c.wafCert) det.push('certificado gerenciado');
        nota = 'O percurso publicado é <strong>internet → WAF → Internet Gateway' +
          (c.loadbalancer ? ' → Load Balancer' : '') + ' → firewall → cargas</strong>. O WAF é serviço ' +
          'de <strong>edge</strong>: atua antes da região, então ataques são barrados sem consumir os ' +
          'recursos da VCN' + (det.length ? ' (' + esc(det.join(' e ')) + ')' : '') + '.' +
          (c.loadbalancer && c.lbCapacidade ? ' O Load Balancer foi dimensionado em <strong>' +
            esc(c.lbCapacidade) + '</strong>.' : '') +
          ' A <strong>VPN</strong> atende a administração por um caminho próprio: o túnel termina no ' +
          '<strong>DRG</strong>, separado do Internet Gateway que recebe o tráfego publicado. ' +
          'Nenhum serviço fica exposto por ela — só quem fecha o túnel alcança o ambiente.';
      } else {
        /* sem WAF não há publicação: o acesso é exclusivamente por VPN */
        titulo = 'Acesso exclusivo por VPN';
        lead = 'Sem link privado, sem farm de terminal service e <strong>sem WAF</strong>, não há ' +
          'publicação na internet: o acesso aos recursos da VCN se dão <strong>exclusivamente por VPN</strong> ' +
          'IPsec/SSL. Nenhum serviço fica exposto.';
        nota = 'O percurso é <strong>local → VPN → DRG → firewall → cargas</strong>. ' +
          'O túnel termina no <strong>DRG</strong>, recurso que encerra VPN site-to-site na OCI — ' +
          'não há Internet Gateway porque nada é publicado. ' +
          'Como não há <strong>WAF</strong> no dimensionamento, não se publica nada na internet — só ' +
          'quem fecha o túnel alcança o ambiente, o que mantém a superfície de exposição mínima. ' +
          'Para publicar aplicações seria necessário incluir <strong>WAF e Load Balancer</strong>; ' +
          'MPLS e FastConnect também podem ser adicionados se houver necessidade de link privado.';
      }
    }

    return '<section id="' + id + '" class="slide"><div class="pad">' +
      '<div class="sec-label">' + esc(cen.nome) + ' — Fluxo de acesso</div>' +
      '<h2>' + esc(titulo) + '</h2>' +
      '<p class="lead">' + lead + '</p>' +
      FLUXO_CSS + (cen.tsplus ? svgFarm(cen) : svgDireto(cen)) +
      '<div class="note">' + nota + '</div>' +
      /* MySQL HeatWave: serviço gerenciado na subnet privada, sem IP público —
         alcançado apenas pelas cargas da VCN e pela VPN de administração */
      (cen.mysql
        ? '<div class="note" style="border-left-color:#00B0EA;"><strong>MySQL HeatWave:</strong> o banco ' +
          'gerenciado fica na <strong>subnet privada</strong>, sem endereço público, e só é alcançado pelas ' +
          'cargas da VCN e pela administração via DRG. ' +
          (cen.mysql.ha
            ? 'Com <strong>alta disponibilidade</strong>, as três instâncias ficam em <strong>fault domains ' +
              'distintos</strong>: a primária atende leitura e escrita, e uma secundária assume automaticamente ' +
              'se ela falhar.'
            : 'O DB System roda em <strong>instância única</strong>, sem alta disponibilidade.') +
          (cen.mysql.heatwave ? ' O <strong>HeatWave Cluster</strong> (' + nf(cen.mysql.heatwaveNodes) +
            (cen.mysql.heatwaveNodes === 1 ? ' node' : ' nodes') + ') acelera as consultas analíticas sobre ' +
            'os mesmos dados.' : '') +
          ' O backup automático vai para o <strong>Object Storage</strong>.</div>'
        : '') +
      (function () {
        /* Bare Metal: servidor físico dedicado, sem migração ao vivo */
        var bm = cen.hosts.filter(function (h) { return h.bareMetal; });
        if (!bm.length) return '';
        return '<div class="note" style="border-left-color:#00B0EA;"><strong>Bare Metal:</strong> ' +
          bm.map(function (h) {
            return '<strong>' + esc(h.nome) + '</strong> (' + esc(h.shape) + ', ' + nf(h.ocpu) + ' OCPU)';
          }).join(', ') +
          (bm.length === 1 ? ' ocupa um servidor físico dedicado' : ' ocupam servidores físicos dedicados') +
          ', na mesma VCN e com o mesmo caminho de acesso das demais cargas. Como não há migração ao vivo, ' +
          'as manutenções da OCI exigem reinício em janela agendada — a redundância vem de uma segunda ' +
          'instância em outro fault domain ou da replicação dos volumes.</div>';
      })() +
      (cen.postgres
        ? '<div class="note" style="border-left-color:#00B0EA;"><strong>PostgreSQL:</strong> o banco ' +
          'gerenciado fica na <strong>subnet privada</strong>, sem endereço público, e só é alcançado pelas ' +
          'cargas da VCN e pela administração via DRG. ' +
          (cen.postgres.ha
            ? 'Com <strong>' + cen.postgres.nodes + ' nós</strong>, o primário atende leitura e escrita e as ' +
              'réplicas, em <strong>fault domains distintos</strong>, assumem automaticamente se ele falhar — sem ' +
              'cópia de dados, porque todos usam o mesmo <strong>Database Optimized Storage</strong>.'
            : 'O DB System roda em <strong>nó único</strong>, sem réplica; os dados ficam no ' +
              '<strong>Database Optimized Storage</strong>, replicado pela própria OCI.') +
          ' O backup automático vai para o <strong>Object Storage</strong>' +
          (cen.postgres.crossRegion ? ', com cópia em outra região' : '') + '.</div>'
        : '') +
      /* A região de DR não entra no desenho — ele trata do acesso, e ali não
         há máquina ligada para acessar. Fica registrada abaixo dele. */
      ((c.fsdr || c.crr)
        ? '<div class="note" style="border-left-color:#00B0EA;"><strong>Região de DR:</strong> ' +
          (cen.totais.crrDiscos
            ? cen.totais.crrDiscos + (cen.totais.crrDiscos === 1 ? ' disco é replicado' : ' discos são replicados') +
              ' de forma assíncrona para outra região pelo <strong>Cross Region Replication</strong>'
            : 'os discos são replicados para outra região') +
          (c.fsdr ? ', e o <strong>Full Stack DR</strong> orquestra a virada: num failover, recria as máquinas ' +
            'a partir das réplicas e as coloca de pé na ordem do plano' : '') +
          '. No dia a dia não há compute ligado na região de DR.</div>'
        : '') +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      esc(cen.nome.toUpperCase()) + ' — FLUXO DE ACESSO</span></div></section>';
  }

  /* 1. Hosts por função (cards) */
  function secInventario(cen, cfg, idx) {
    var id = 's_inv_' + idx, t = cen.totais;
    var isGpu = function (h) { return /GPU/i.test(h.shape || ''); };
    var gpuHosts = cen.hosts.filter(isGpu);
    var cards = cen.grupos.map(function (g) {
      var hosts = g.hosts.filter(function (h) { return !isGpu(h); });
      if (!hosts.length) return '';
      var membros = hosts.map(function (h) {
        var sp = [h.so, h.shape, nf(h.ocpu) + ' OCPU', gb(h.ram),
                  gb(h.boot + h.object + h.block)];
        if (h.burstable) sp.push('burstable ' + h.burstable);
        if (h.janela !== '24h') sp.push(h.janela);
        if (h.dbStandby) sp.push('standby de ' + h.dbStandby.origem +
          (h.dbStandby.modo ? ' (' + h.dbStandby.modo + ')' : ''));
        return '<div class="mfn-m"><div class="nm">' + esc(h.nome) + '</div>' +
               '<div class="sp">' + esc(sp.filter(Boolean).join(' · ')) + '</div></div>';
      }).join('');
      /* acima de 6 máquinas o card ficaria alto demais e esticaria a coluna:
         a lista passa a duas colunas internas e o card volta a uma altura
         próxima à dos demais. */
      var largo = hosts.length > 6;
      return '<div class="mfn-card' + (largo ? ' mfn-2col' : '') + '">' +
             '<div class="mfn-top"><h3>' + esc(g.nome) + '</h3>' +
             '<span class="cnt">' + hosts.length + '</span></div>' +
             '<div class="mfn-desc">' + esc(g.desc) + '</div>' +
             (largo ? '<div class="mfn-lista-2col">' + membros + '</div>' : membros) +
             '</div>';
    }).join('');

    var gpuCards = gpuHosts.map(function (h) {
      var gpuNome = h.gpu ? nf(h.gpu) + (h.gpu === 1 ? ' GPU' : ' GPUs') : 'GPU';
      return '<div class="mfn-card gpu-card"><div class="mfn-top"><h3>Recurso de GPU</h3>' +
        '<span class="cnt">GPU</span></div>' +
        '<div class="mfn-desc">' + esc(h.nome) + '</div>' +
        '<div class="mfn-m"><div class="nm">' + esc(h.shape) + '</div>' +
        '<div class="sp">' + esc(gpuNome + ' · ' + nf(h.gpuMemory || h.ram) + ' GB RAM') + '</div></div>' +
        '</div>';
    }).join('');

    var janela = t.ocpuRed
      ? nf(t.ocpu24) + ' OCPU em janela 24h · ' + nf(t.ocpuRed) + ' OCPU em janela reduzida'
      : 'Todas as máquinas em janela 24h';
    var stor = [];
    if (t.blkBal) stor.push(gb(t.blkBal) + ' balanced');
    if (t.blkHigh) stor.push(gb(t.blkHigh) + ' high');
    if (t.blkLow) stor.push(gb(t.blkLow) + ' low cost');
    if (t.blkUltra) stor.push(gb(t.blkUltra) + ' ultra high');
    if (t.object) stor.push(gb(t.object) + ' object');
    var lic = [];
    if (t.spla) lic.push(nf(t.spla) + ' SPLA');
    if (t.tsUnl) lic.push(nf(t.tsUnl) + ' TS ilimitado');
    if (t.tsUnit) lic.push(nf(t.tsUnit) + ' TS unitária');

    /* Réplicas da região de DR: um card próprio, fora da contagem de
       máquinas — não há compute ligado, só o storage replicado. */
    var sb = cen.standby || [];
    var drCard = sb.length
      ? '<div class="mfn-card"><div class="mfn-top"><h3>Região de DR</h3>' +
        '<span class="cnt">' + sb.length + '</span></div>' +
        '<div class="mfn-desc">Réplicas protegidas pelo Full Stack DR, sem compute ligado</div>' +
        sb.map(function (r) {
          var sp = ['protege ' + (r.host ? r.host.nome : r.origem)];
          if (r.fsdr) sp.push(nf(r.fsdr) + ' OCPU protegidas');
          if (r.blkLow) sp.push(gb(r.blkLow) + ' low cost');
          if (r.object) sp.push(gb(r.object) + ' object');
          return '<div class="mfn-m"><div class="nm">' + esc(r.nome) + '</div>' +
                 '<div class="sp">' + esc(sp.join(' · ')) + '</div></div>';
        }).join('') + '</div>'
      : '';

    var totCard =
      '<div class="mfn-card" style="background:#13242E;border-left-color:var(--cyan);">' +
      '<div class="mfn-top"><h3 style="color:#fff;">Totais do cenário</h3>' +
      '<span class="cnt" style="color:var(--cyan);">' + t.hosts + '</span></div>' +
      '<div class="mfn-desc" style="color:#9BA4AB;">Máquinas provisionadas</div>' +
      '<div class="mfn-m" style="border-color:rgba(255,255,255,.12);">' +
      '<div class="nm" style="color:#fff;">' + nf(t.ocpu) + ' OCPU · ' + gb(t.ram) + ' RAM</div>' +
      '<div class="sp" style="color:#9BA4AB;">' + esc(janela) + '</div></div>' +
      '<div class="mfn-m" style="border-color:rgba(255,255,255,.12);">' +
      '<div class="nm" style="color:#fff;">' + gb(t.disco) + ' em discos</div>' +
      '<div class="sp" style="color:#9BA4AB;">' + esc(stor.join(' · ') || 'Boot volume ' + gb(t.boot)) + '</div></div>' +
      (lic.length ? '<div class="mfn-m" style="border-color:rgba(255,255,255,.12);">' +
        '<div class="nm" style="color:#fff;">' + esc(lic.slice(0, 2).join(' · ')) + '</div>' +
        '<div class="sp" style="color:#9BA4AB;">' + esc(lic.join(' · ')) + '</div></div>' : '') +
      '</div>';

    return '<section id="' + id + '" class="slide"><div class="pad">' +
      '<div class="sec-label">' + esc(cen.nome) + ' — Hosts por função</div>' +
      '<h2>Hosts organizados por função</h2>' +
      '<p class="sublead">' + (t.hosts === 1 ? 'A máquina' : 'As ' + t.hosts + ' máquinas') + ' do <strong style="font-weight:700;color:var(--ink);">' +
      esc(cen.nome.toUpperCase()) +
      '</strong>, ' + (t.hosts === 1 ? 'agrupada pelo seu papel' : 'agrupadas pelo papel de cada uma') + '. O volume soma boot volume, block volumes e as ' +
      'áreas do banco; o object storage é contado à parte.</p>' +
      '<div class="mfn">' + gpuCards + cards + drCard + totCard + '</div>' +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      esc(cen.nome.toUpperCase()) + ' — HOSTS</span></div></section>';
  }

  /* 2. Hosts detalhados (tabela) */
  function secDetalhe(cen, cfg, idx) {
    var id = 's_det_' + idx, t = cen.totais;
    var isGpu = function (h) { return /GPU/i.test(h.shape || ''); };
    /* O Base Database é um serviço gerenciado, não uma VM: cobra por pacote de
       OCPU, tem edição e versão de banco, e o storage é dividido em áreas
       próprias (dados, FRA, dump) que nenhum outro host tem. Misturá-lo na
       tabela de compute obrigava a carregar colunas vazias em todas as VMs —
       vai em tabela própria, como a GPU. */
    /* Só o Oracle PaaS é serviço gerenciado. O SQL Server é IaaS — roda dentro
       de uma VM comum, com boot, block volumes e tiers iguais aos das demais
       máquinas — e por isso não cabe na tabela do Base Database, que descreve
       áreas (DATA, FRA) e licença por pacote de OCPU que ele não tem. Ele ganha
       tabela própria, com as mesmas colunas das VMs, trocando apenas a coluna
       de licenças pelas licenças do SQL. */
    var isPaas = function (h) { return h.tipo === 'OraclePAAS'; };
    var isSql = function (h) { return h.tipo === 'BDSQL'; };
    var gpuHosts = cen.hosts.filter(isGpu);
    var dbHosts = cen.hosts.filter(function (h) { return !isGpu(h) && isPaas(h); });
    var sqlHosts = cen.hosts.filter(function (h) { return !isGpu(h) && isSql(h); });
    var hostsTab = cen.hosts.filter(function (h) {
      return !isGpu(h) && !isPaas(h) && !isSql(h);
    });
    var somaDb = function (f) {
      return dbHosts.reduce(function (a, h) { return a + (Number(f(h)) || 0); }, 0);
    };

    /* Colunas da tabela, declaradas na ordem em que aparecem. Cada uma sabe
       ler o seu valor, somar o seu total e dizer se tem conteúdo — assim a
       ordem e a regra de omissão ficam num lugar só, e não espalhadas entre
       cabeçalho, linhas e rodapé (onde saíam de sincronia com facilidade).

       `vazia` decide o que some da tabela: coluna sem nenhum valor em nenhum
       host não ajuda a ler o dimensionamento e só consome largura.

       A definição é uma função do conjunto de hosts porque duas tabelas a
       usam: a de compute e a do SQL Server, que é IaaS e se descreve com as
       mesmas colunas. Cada uma soma e omite sobre as suas próprias máquinas —
       uma coluna vazia nas VMs pode ter conteúdo nos hosts de SQL. */
    function colunasDe(hosts, licPorQtd) {
      var soma = function (f) {
        return hosts.reduce(function (a, h) { return a + (Number(f(h)) || 0); }, 0);
      };
      /* Totais de licença: contam só as máquinas que esta tabela lista, já que
         banco, SQL e GPU vivem em tabelas próprias. */
      var licTot = [];
      var splaTab = soma(function (h) { return h.spla; });
      var sqlTab = soma(function (h) { return h.sqlPacks; });
      if (sqlTab) {
        var cores = soma(function (h) { return h.sqlCores; });
        licTot.push(nf(sqlTab) + ' × 4CORE · ' + nf(cores) + ' cores');
      }
      if (splaTab) licTot.push(nf(splaTab) + ' SPLA');
      /* Os índices de block volume presentes no cenário, em ordem. Usamos o
         número da chave ("1 GB BLOCK VOLUME 2" -> 2), não a posição na lista:
         um host pode ter o volume 2 sem ter o 1, e pela posição ele cairia na
         coluna do 1 — dizendo que é outro disco. */
      var idxBlocks = [];
      hosts.forEach(function (h) {
        (h.blocks || []).forEach(function (b) {
          if (idxBlocks.indexOf(b.idx) === -1) idxBlocks.push(b.idx);
        });
      });
      idxBlocks.sort(function (a, b) { return a - b; });
      var blocoN = function (h, n) {
        var v = (h.blocks || []).filter(function (b) { return b.idx === n; });
        return v.length ? v[0] : null;
      };
      /* Retenção e replicação são do disco, não da máquina: cada volume tem a
         sua política de backup e decide se replica para a região de DR. As
         duas informações dividem a célula para não abrir mais um par de
         colunas por volume numa tabela que já rola na horizontal. */
      var retCel = function (ret, crr) {
        if (!ret && !crr) return '—';
        return esc(ret || '—') + (crr ? ' <span class="badge conf" title="Cross Region Replication">cross-region</span>' : '');
      };

      var COLS = [
        { h: 'Máquina', cls: 'vmname', v: function (h) { return esc(h.nome); },
          tot: 'TOTAL · ' + hosts.length + (hosts.length === 1 ? ' máquina' : ' máquinas') },
        { h: 'S.O.', v: function (h) { return osBadge(h.so); },
          vazia: function () { return !hosts.some(function (h) { return h.so; }); } },
        { h: 'Shape', v: function (h) { return esc(h.shape + (h.tipo === 'OraclePAAS' ? ' · PaaS' : '')); },
          vazia: function () { return !hosts.some(function (h) { return h.shape; }); } },
        { h: 'OCPU', num: true, v: function (h) { return nf(h.ocpu); },
          tot: nf(soma(function (h) { return h.ocpu; })),
          vazia: function () { return !soma(function (h) { return h.ocpu; }); } },
        /* Base da instância burstable, logo depois das OCPU que ela qualifica:
           4 OCPU com base de 12,5% não é o mesmo compute que 4 OCPU regulares. */
        { h: 'Burstable', v: function (h) {
            return h.burstable ? '<span class="badge flex">base ' + esc(h.burstable) + '</span>' : '—';
          },
          vazia: function () { return !hosts.some(function (h) { return h.burstable; }); } },
        { h: 'RAM', num: true, v: function (h) { return gb(h.ram); },
          tot: gb(soma(function (h) { return h.ram; })),
          vazia: function () { return !soma(function (h) { return h.ram; }); } },

        /* Boot e seu tier, depois cada block com o tier dele: o par anda junto
           para que o leitor associe o disco à performance contratada. */
        { h: 'Boot', num: true, v: function (h) { return h.boot ? gb(h.boot) : '—'; },
          tot: gb(soma(function (h) { return h.boot; })),
          vazia: function () { return !soma(function (h) { return h.boot; }); } },
        { h: 'Perf. boot', v: function (h) { return esc(h.bootPerf || '—'); },
          vazia: function () { return !hosts.some(function (h) { return h.bootPerf; }); } },
        { h: 'Ret. boot', v: function (h) { return h.boot ? retCel(h.bootRet, h.bootCrr) : '—'; },
          vazia: function () { return !hosts.some(function (h) { return h.boot && (h.bootRet || h.bootCrr); }); } }
      ];

      /* Um par de colunas por block volume, individualizado — somar os discos
         esconderia que são volumes distintos, com tiers que podem divergir. */
      idxBlocks.forEach(function (n) {
        (function () {
          var rot = idxBlocks.length > 1 ? ' ' + n : '';
          COLS.push({ h: 'Block' + rot, num: true,
            v: function (h) { var b = blocoN(h, n); return b ? gb(b.gb) : '—'; },
            tot: gb(soma(function (h) { var b = blocoN(h, n); return b ? b.gb : 0; })),
            vazia: function () { return !soma(function (h) { var b = blocoN(h, n); return b ? b.gb : 0; }); } });
          COLS.push({ h: 'Perf. block' + rot,
            v: function (h) { var b = blocoN(h, n); return esc((b && b.perf) || '—'); },
            vazia: function () { return !hosts.some(function (h) { var b = blocoN(h, n); return b && b.perf; }); } });
          COLS.push({ h: 'Ret. block' + rot,
            v: function (h) { var b = blocoN(h, n); return b ? retCel(b.ret, b.crr) : '—'; },
            vazia: function () { return !hosts.some(function (h) { var b = blocoN(h, n); return b && (b.ret || b.crr); }); } });
        })();
      });

      /* Data e Recovery Area são storage do Base Database Service: só existem em
         host de banco, e a regra de omissão já os tira quando não há banco. */
      /* Data e Recovery Area saíram daqui: são áreas do Base Database e agora
         vivem na tabela dele. */
      COLS.push(
        { h: 'Object', num: true, v: function (h) { return h.object ? gb(h.object) : '—'; },
          tot: gb(soma(function (h) { return h.object; })),
          vazia: function () { return !soma(function (h) { return h.object; }); } },
        { h: 'Janela', v: function (h) { return esc(h.janela); },
          vazia: function () { return !hosts.some(function (h) { return h.janela; }); } }
      );
      /* Na tabela do SQL a licença sai em quantidade, uma coluna por produto:
         pacotes de 4 cores do SQL e licenças SPLA do Windows. */
      if (licPorQtd) {
        COLS.push(
          { h: 'Licenças · SQL', num: true, v: function (h) { return h.sqlPacks ? nf(h.sqlPacks) : '—'; },
            tot: nf(sqlTab), vazia: function () { return !sqlTab; } },
          { h: 'Licenças · Windows SPLA', num: true, v: function (h) { return h.spla ? nf(h.spla) : '—'; },
            tot: nf(splaTab), vazia: function () { return !splaTab; } }
        );
      } else {
        COLS.push(
          { h: 'Licenças',
            v: function (h) { return esc(h.licencas); }, tot: esc(licTot.join(' · ') || '—'),
            vazia: function () { return !hosts.some(function (h) { return h.licencas; }); } }
        );
      }

      return COLS.filter(function (c) { return !c.vazia || !c.vazia(); });
    }

    var cols = colunasDe(hostsTab);



    /* Muitas colunas: aperta a fonte e o respiro das células para caber mais
       antes de o scroll horizontal precisar entrar em ação. Vale para a seção
       inteira, então olha a tabela mais larga — a do banco costuma ser ela. */
    var larga = cols.length > 10;

    var thead = '<tr>' + cols.map(function (c) {
      return '<th' + (c.num ? ' class="num"' : '') + '>' + esc(c.h) + '</th>';
    }).join('') + '</tr>';

    var linhas = hostsTab.map(function (h) {
      return '<tr>' + cols.map(function (c) {
        var cl = c.cls || (c.num ? 'num' : '');
        return '<td' + (cl ? ' class="' + cl + '"' : '') + '>' + c.v(h) + '</td>';
      }).join('') + '</tr>';
    }).join('');

    var total = '<tr>' + cols.map(function (c) {
      var cl = (c.num ? 'num strong' : 'strong');
      return '<td class="' + cl + '">' + (c.tot === undefined ? '' : c.tot) + '</td>';
    }).join('') + '</tr>';

    /* Tabela do Base Database. Estrutura própria porque o serviço gerenciado
       não se descreve com as colunas de uma VM: o compute vem em pacote de
       OCPU com licença embutida, e o storage é dividido em áreas com função e
       tier distintos — dados, FRA (recovery) e dump. */
    var simNao = function (v) {
      return v
        ? '<span class="badge conf">sim</span>'
        : '<span style="color:#8B949B;">não</span>';
    };
    var DBCOLS = [
      { h: 'Instância', cls: 'vmname', v: function (h) {
          /* banco standby: deixa claro de quem ele é cópia e como é atualizado */
          if (!h.dbStandby) return esc(h.nome);
          return esc(h.nome) + '<div style="font-size:11px;color:#8B949B;font-weight:400;margin-top:2px;">' +
            'standby de ' + esc(h.dbStandby.origem) +
            (h.dbStandby.modo ? ' · ' + esc(h.dbStandby.modo) : '') + '</div>';
        } },
      { h: 'Edição', v: function (h) { return esc(h.edicaoDB ? 'Oracle ' + h.edicaoDB : '—'); },
        vazia: function () { return !dbHosts.some(function (h) { return h.edicaoDB; }); } },
      { h: 'Versão', v: function (h) {
          /* "Oracle Database 19c" -> "19c": a coluna Edição já diz que é Oracle */
          var m = String(h.dbVersao || '').match(/(\d+\s*c)/i);
          return esc(m ? m[1] : (h.dbVersao || '—'));
        },
        vazia: function () { return !dbHosts.some(function (h) { return h.dbVersao; }); } },
      { h: 'Shape', v: function (h) { return esc(h.shape || '—'); },
        vazia: function () { return !dbHosts.some(function (h) { return h.shape; }); } },
      { h: 'S.O.', v: function (h) { return osBadge(h.so); },
        vazia: function () { return !dbHosts.some(function (h) { return h.so; }); } },
      { h: 'OCPU', num: true, v: function (h) { return nf(h.ocpu); },
        tot: nf(somaDb(function (h) { return h.ocpu; })),
        vazia: function () { return !somaDb(function (h) { return h.ocpu; }); } },
      { h: 'RAM', num: true, v: function (h) { return gb(h.ram); },
        tot: gb(somaDb(function (h) { return h.ram; })),
        vazia: function () { return !somaDb(function (h) { return h.ram; }); } },

      /* Storage do Base Database: BOOT, a área de dados e a recovery area, mais
         a retenção. O serviço é gerenciado — as áreas internas e os tiers de
         cada volume são decisão da Oracle, não do dimensionamento, e não fazem
         parte do que se contrata aqui. */
      { h: 'Boot', num: true, v: function (h) { return h.boot ? gb(h.boot) : '—'; },
        tot: gb(somaDb(function (h) { return h.boot; })),
        vazia: function () { return !somaDb(function (h) { return h.boot; }); } },
      { h: 'Data', num: true, v: function (h) { return h.dataStorage ? gb(h.dataStorage) : '—'; },
        tot: gb(somaDb(function (h) { return h.dataStorage; })),
        vazia: function () { return !somaDb(function (h) { return h.dataStorage; }); } },
      { h: 'Reco', num: true, v: function (h) { return h.recoveryStorage ? gb(h.recoveryStorage) : '—'; },
        tot: gb(somaDb(function (h) { return h.recoveryStorage; })),
        vazia: function () { return !somaDb(function (h) { return h.recoveryStorage; }); } },
      { h: 'Retenção', v: function (h) { return esc(h.retencao || '—'); },
        vazia: function () { return !dbHosts.some(function (h) { return h.retencao; }); } },

      /* Contingência: Data Guard exige Enterprise; na Standard a alternativa é
         o Refreshable PDB. Só aparecem quando algum banco os usa. */
      { h: 'Data Guard', v: function (h) {
          /* no par primário/standby, o papel de cada banco na replicação */
          if (h.dataguard && h.dbStandby) return '<span class="badge flex">standby</span>';
          if (h.dataguard && h.dbStandbyDe) return '<span class="badge conf">primário</span>';
          return simNao(h.dataguard);
        },
        vazia: function () { return !dbHosts.some(function (h) { return h.dataguard; }); } },
      { h: 'Refresh PDB', v: function (h) {
          /* no par primário/standby, o papel de cada banco no refresh */
          if (h.refreshPdb && h.dbStandby) return '<span class="badge flex">standby</span>';
          if (h.refreshPdb && h.dbStandbyDe) return '<span class="badge conf">primário</span>';
          return simNao(h.refreshPdb);
        },
        vazia: function () { return !dbHosts.some(function (h) { return h.refreshPdb; }); } }
    ];

    var dbCols = DBCOLS.filter(function (c) { return !c.vazia || !c.vazia(); });
    var dbTotalLinha = dbHosts.length > 1
      ? '<tr>' + dbCols.map(function (c) {
          var cl = (c.num ? 'num strong' : 'strong');
          var val = c.tot === undefined
            ? (c === dbCols[0] ? 'TOTAL · ' + dbHosts.length + ' instâncias' : '')
            : c.tot;
          return '<td class="' + cl + '">' + val + '</td>';
        }).join('') + '</tr>'
      : '';

    var dbTabela = dbHosts.length
      ? '<h3 style="margin-top:28px;">Base Database Service · Serviço Gerenciado</h3>' +
        '<p class="lead" style="margin-top:4px;">Instâncias Oracle em PaaS, com licença inclusa no pacote de OCPU. ' +
        'O dimensionamento define o boot, a área de dados (DATA), a recovery area (RECO) e a retenção de backup.</p>' +
        '<div class="tw"><table' + (dbCols.length > 10 ? ' style="font-size:11.5px;"' : '') + '>' +
        '<thead><tr>' + dbCols.map(function (c) {
          return '<th' + (c.num ? ' class="num"' : '') + '>' + esc(c.h) + '</th>';
        }).join('') + '</tr></thead><tbody>' +
        dbHosts.map(function (h) {
          return '<tr>' + dbCols.map(function (c) {
            var cl = c.cls || (c.num ? 'num' : '');
            return '<td' + (cl ? ' class="' + cl + '"' : '') + '>' + c.v(h) + '</td>';
          }).join('') + '</tr>';
        }).join('') + dbTotalLinha + '</tbody></table></div>'
      : '';

    /* Tabela do SQL Server. Mesmas colunas das VMs — porque é isso que ele é:
       uma VM com o banco instalado dentro — trocando o rótulo da coluna de
       licenças, que aqui carrega os pacotes de 4 cores além do SPLA do
       Windows. Fica em tabela própria para que o leitor identifique os hosts
       de banco sem procurá-los no meio das máquinas de aplicação. */
    var sqlCols = colunasDe(sqlHosts, true);
    var sqlLarga = sqlCols.length > 10;
    var sqlTotalLinha = sqlHosts.length > 1
      ? '<tr>' + sqlCols.map(function (c) {
          var cl = (c.num ? 'num strong' : 'strong');
          return '<td class="' + cl + '">' + (c.tot === undefined ? '' : c.tot) + '</td>';
        }).join('') + '</tr>'
      : '';

    var sqlTabela = sqlHosts.length
      ? '<h3 style="margin-top:28px;">SQL Server · Instalado na instância (IaaS)</h3>' +
        '<p class="lead" style="margin-top:4px;">Máquinas de compute com o SQL Server instalado — ' +
        'mesmo modelo de shape, boot e block volumes das demais VMs. A licença do banco é ' +
        'cobrada à parte, em pacotes de 4 cores sob SPLA, somada à licença do Windows Server.</p>' +
        '<div class="tw"><table' + (sqlLarga ? ' style="font-size:11.5px;"' : '') + '>' +
        '<thead><tr>' + sqlCols.map(function (c) {
          return '<th' + (c.num ? ' class="num"' : '') + '>' + esc(c.h) + '</th>';
        }).join('') + '</tr></thead><tbody>' +
        sqlHosts.map(function (h) {
          return '<tr>' + sqlCols.map(function (c) {
            var cl = c.cls || (c.num ? 'num' : '');
            return '<td' + (cl ? ' class="' + cl + '"' : '') + '>' + c.v(h) + '</td>';
          }).join('') + '</tr>';
        }).join('') + sqlTotalLinha + '</tbody></table></div>'
      : '';

    /* Bancos PaaS (MySQL HeatWave e PostgreSQL). Vêm de linhas SERVICOS, não
       de hosts, mas são compute e storage contratados e precisam estar aqui
       como os demais bancos: cada um em tabela própria, com as colunas do
       serviço, no mesmo formato da tabela do Base Database. A regra de omissão
       é a mesma — coluna sem valor não entra. */
    var tabelaPaaS = function (titulo, lead, cols, itens) {
      var cs = cols.filter(function (c) { return !c.vazia || !c.vazia(); });
      return '<h3 style="margin-top:28px;">' + titulo + '</h3>' +
        '<p class="lead" style="margin-top:4px;">' + lead + '</p>' +
        '<div class="tw"><table' + (cs.length > 10 ? ' style="font-size:11.5px;"' : '') + '>' +
        '<thead><tr>' + cs.map(function (c) {
          return '<th' + (c.num ? ' class="num"' : '') + '>' + esc(c.h) + '</th>';
        }).join('') + '</tr></thead><tbody>' +
        itens.map(function (x) {
          return '<tr>' + cs.map(function (c) {
            var cl = c.cls || (c.num ? 'num' : '');
            return '<td' + (cl ? ' class="' + cl + '"' : '') + '>' + c.v(x) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    };
    var my = cen.mysql;
    var mysqlTabela = my ? tabelaPaaS('MySQL HeatWave · Serviço Gerenciado',
      'Banco MySQL em PaaS: a Oracle opera o DB System, o backup e o failover. O dimensionamento define ' +
      'o shape das instâncias, a alta disponibilidade, o storage e, quando contratados, o HeatWave Cluster e o Lakehouse.',
      [
        { h: 'Instância', cls: 'vmname', v: function (m) { return esc(m.descricao); } },
        { h: 'Shape', v: function (m) { return esc(m.shape); } },
        { h: 'Inst.', num: true, v: function (m) { return nf(m.instancias); } },
        { h: 'HA', v: function (m) { return simNao(m.ha); } },
        { h: 'Storage', num: true, v: function (m) {
            return m.storage ? gb(m.storage) : '—';
          }, vazia: function () { return !my.storage; } },
        { h: 'Expansão', v: function (m) {
            return m.expansao ? 'até ' + (m.expansaoMax ? gb(m.expansaoMax) : '—') : simNao(false);
          } },
        { h: 'Backup', num: true, v: function (m) { return m.backup ? gb(m.backup) : '—'; },
          vazia: function () { return !my.backup; } },
        { h: 'Retenção', v: function (m) { return esc(m.retencao || '—'); },
          vazia: function () { return !my.retencao; } },
        { h: 'Cross-region', v: function (m) { return simNao(m.crossRegion); } },
        { h: 'HeatWave', v: function (m) {
            return m.heatwave ? esc(nf(m.heatwaveNodes) + ' × ' + (m.heatwaveShape || 'node') +
              (m.heatwaveGB ? ' · ' + gb(m.heatwaveGB) : '')) : simNao(false);
          } },
        { h: 'Lakehouse', v: function (m) {
            return m.lakehouse ? (m.lakehouseGB ? gb(m.lakehouseGB) : simNao(true)) : simNao(false);
          } },
        { h: 'Object', num: true, v: function (m) { return m.object ? gb(m.object) : '—'; },
          vazia: function () { return !my.object; } }
      ], [my]) : '';
    var pg = cen.postgres;
    var pgTabela = pg ? tabelaPaaS('PostgreSQL · Serviço Gerenciado',
      'OCI Database with PostgreSQL: a Oracle opera o DB System, o backup e o failover. Os nós compartilham o ' +
      'Database Optimized Storage, regional, com desempenho definido pelo performance tier.',
      [
        { h: 'Instância', cls: 'vmname', v: function (p) { return esc(p.descricao); } },
        { h: 'Shape', v: function (p) { return esc(p.shape || '—'); } },
        { h: 'Nós', num: true, v: function (p) { return nf(p.nodes); } },
        { h: 'OCPU/nó', num: true, v: function (p) { return nf(p.ocpuNode); },
          vazia: function () { return !pg.ocpuNode; } },
        { h: 'RAM/nó', num: true, v: function (p) { return gb(p.ramNode); },
          vazia: function () { return !pg.ramNode; } },
        { h: 'OCPU total', num: true, v: function (p) { return nf(p.ocpuNode * p.nodes); },
          vazia: function () { return !pg.ocpuNode || pg.nodes < 2; } },
        { h: 'RAM total', num: true, v: function (p) { return gb(p.ramNode * p.nodes); },
          vazia: function () { return !pg.ramNode || pg.nodes < 2; } },
        { h: 'HA', v: function (p) { return simNao(p.ha); } },
        { h: 'Storage', num: true, v: function (p) { return p.storage ? gb(p.storage) : '—'; },
          vazia: function () { return !pg.storage; } },
        { h: 'Perf. tier', v: function (p) { return esc(p.tier || '—'); },
          vazia: function () { return !pg.tier; } },
        { h: 'Retenção', v: function (p) { return esc(p.retencao || '—'); },
          vazia: function () { return !pg.retencao; } },
        { h: 'Cross-region', v: function (p) { return simNao(p.crossRegion); } },
        { h: 'Object', num: true, v: function (p) { return p.object ? gb(p.object) : '—'; },
          vazia: function () { return !pg.object; } }
      ], [pg]) : '';

    var gpuLinhas = gpuHosts.map(function (h) {
      return '<tr><td class="vmname">' + esc(h.nome) + '</td>' +
        '<td>' + osBadge(h.so) + '</td>' +
        '<td>' + esc(h.shape) + '</td>' +
        '<td class="num">' + nf(h.ocpu) + '</td>' +
        '<td class="num">' + gb(h.gpuMemory || 0) + '</td>' +
        '<td class="num">' + gb(h.ram) + '</td>' +
        '<td class="num">' + gb(h.boot) + '</td>' +
        '<td class="num">' + gb(h.block) + '</td>' +
        '<td class="num">' + gb(h.object) + '</td>' +
        '<td>' + esc(h.licencas) + '</td></tr>';
    }).join('');

    var gpuTabela = gpuHosts.length
      ? '<h3 style="margin-top:28px;">Recursos GPU</h3>' +
        '<table><thead><tr><th>Máquina</th><th>S.O.</th><th>Shape</th>' +
        '<th class="num">OCPU</th><th class="num">RAM GPU</th>' +
        '<th class="num">RAM total</th><th class="num">Boot</th><th class="num">Block</th>' +
        '<th class="num">Object</th><th>Licenças</th></tr></thead><tbody>' + gpuLinhas + '</tbody></table>'
      : '';

    /* Região de DR. As linhas -STANDBY do sizing não são máquinas: a VM só
       é recriada ali num failover. O que existe no dia a dia é o storage
       replicado e a proteção do FSDR — daí uma tabela própria, com a máquina
       de origem ao lado, em vez de linhas zeradas no meio do compute. */
    var sb = cen.standby || [];
    var drTabela = sb.length
      ? '<h3 style="margin-top:28px;">Região de DR · Réplicas protegidas pelo Full Stack DR</h3>' +
        '<p class="lead" style="margin-top:4px;">Sem compute ligado na região de DR: no failover, o FSDR recria ' +
        'cada máquina a partir dos discos replicados. A réplica é cobrada em Block Storage Lower Cost, e o FSDR ' +
        'por OCPU protegida.</p>' +
        '<div class="tw"><table><thead><tr><th>Réplica</th><th>Protege</th>' +
        '<th class="num">FSDR · OCPU</th><th class="num">Block low cost</th><th class="num">Object</th>' +
        '</tr></thead><tbody>' +
        sb.map(function (r) {
          return '<tr><td class="vmname">' + esc(r.nome) + '</td>' +
            '<td>' + esc(r.host ? r.host.nome + ' · ' + r.host.shape : r.origem) + '</td>' +
            '<td class="num">' + nf(r.fsdr) + '</td>' +
            '<td class="num">' + (r.blkLow ? gb(r.blkLow) : '—') + '</td>' +
            '<td class="num">' + (r.object ? gb(r.object) : '—') + '</td></tr>';
        }).join('') +
        (sb.length > 1
          ? '<tr><td class="strong">TOTAL · ' + sb.length + ' réplicas</td><td></td>' +
            '<td class="num strong">' + nf(t.dr.fsdr) + '</td>' +
            '<td class="num strong">' + gb(t.dr.blkLow) + '</td>' +
            '<td class="num strong">' + gb(t.dr.object) + '</td></tr>'
          : '') +
        '</tbody></table></div>'
      : '';

    /* cards de destaque, montados a partir do que existe no cenário */
    var cards = [];
    var cdr = cen.conectividade || {};
    if (cdr.fsdr || cdr.crr) {
      cards.push('<div class="card"><h3>Continuidade em outra região</h3><p>' +
        (t.crrDiscos ? '<strong>' + t.crrDiscos + (t.crrDiscos === 1 ? ' disco replicado' : ' discos replicados') +
          '</strong> (' + gb(t.crrGB) + ') por Cross Region Replication' : 'Replicação para a região de DR') +
        (cdr.fsdr ? ', com a virada orquestrada pelo <strong>Full Stack DR</strong>' +
          (t.dr.fsdr ? ' — ' + nf(t.dr.fsdr) + ' OCPU protegidas' : '') : '') +
        '.</p></div>');
    }
    /* Contingência do banco: o standby é um DB System ligado na região
       secundária. Com Data Guard, recebe o redo do primário em tempo real e
       assume por switchover/failover; com Refresh PDB, o PDB é clonado do
       primário e atualizado periodicamente (alternativa na edição Standard). */
    var TXT_SB = {
      'Data Guard': ', sincronizado com o primário pelo Oracle Data Guard: o redo é aplicado ' +
        'continuamente no standby, que assume por switchover ou failover.',
      'Refresh PDB': ', com o PDB clonado do primário e atualizado de forma automática por Refresh PDB — ' +
        'a alternativa ao Data Guard na edição Standard.'
    };
    ['Data Guard', 'Refresh PDB'].forEach(function (modo) {
      var dbSb = cen.hosts.filter(function (h) { return h.dbStandby && h.dbStandby.modo === modo; });
      if (!dbSb.length) return;
      cards.push('<div class="card"><h3>Contingência do banco · ' + modo + '</h3><p>' +
        dbSb.map(function (h) {
          return '<strong>' + esc(h.nome) + '</strong> (' + nf(h.ocpu) + ' OCPU · ' + gb(h.ram) +
            ') é o standby de <strong>' + esc(h.dbStandby.origem) + '</strong>';
        }).join('; ') + TXT_SB[modo] + '</p></div>');
    });
    if (t.blkHigh) {
      cards.push('<div class="card"><h3>Block storage de alta performance</h3><p>O ambiente reserva <strong>' +
        gb(t.blkHigh) + ' em high performance</strong>, direcionados às cargas de banco de dados (dados, FRA e dump).</p></div>');
    }
    if (t.burstHosts) {
      var bases = [];
      cen.hosts.forEach(function (h) {
        if (h.burstable && bases.indexOf(h.burstable) === -1) bases.push(h.burstable);
      });
      cards.push('<div class="card"><h3>Instâncias burstable</h3><p><strong>' + t.burstHosts +
        (t.burstHosts === 1 ? ' máquina' : ' máquinas') + ' (' + nf(t.ocpuBurst) + ' OCPU)</strong> com base de ' +
        '<strong>' + esc(bases.join(' e ')) + '</strong>: a CPU garantida é a base, com picos até o núcleo ' +
        'inteiro, e a cobrança da OCPU segue a base.</p></div>');
    }
    if (t.ocpuRed) {
      cards.push('<div class="card"><h3>Janela reduzida</h3><p><strong>' + nf(t.ocpuRed) +
        ' OCPU</strong> operam em janela reduzida com desligamento programado. Isso corta a cobrança de compute fora do horário comercial sem alterar a capacidade de pico.</p></div>');
    }
    if (t.spla) {
      /* A retenção é por disco: uma só em todo o ambiente vira frase direta;
         várias são listadas, e o detalhe fica nas colunas da tabela. */
      var rets = t.retencoes || [];
      cards.push('<div class="card"><h3>Licenciamento e retenção</h3><p>' +
        '<strong>' + nf(t.spla) + ' licenças SPLA</strong>' +
        (rets.length === 1 ? '. Backup em Object Storage com retenção de <strong>' + esc(rets[0]) + '</strong> em todos os discos' : '') +
        (rets.length > 1 ? '. Backup em Object Storage com retenção definida por disco: <strong>' +
          esc(rets.join(', ')) + '</strong>' : '') +
        '.</p></div>');
    }
    if (t.usuarios) {
      cards.push('<div class="card"><h3>Usuários publicados</h3><p>O cenário atende <strong>' +
        nf(t.usuarios) + ' usuários</strong> em sessões de terminal service.</p></div>');
    }
    var cardsHtml = cards.length
      ? '<div class="grid3" style="margin-top:26px;">' + cards.slice(0, 3).join('') + '</div>' : '';

    /* serviços avulsos do cenário */
    var svc = '';
    /* MySQL e PostgreSQL já têm tabela própria acima: repeti-los aqui seria
       listar as chaves do sizing de novo */
    var bancoPaaS = function (s) {
      return s.itens.some(function (i) {
        return /^MySQL Database\s*-\s*.*ECPU/i.test(i.nome) || /^Database PostgreSQL|^Nodes por Cluster PostgreSQL/i.test(i.nome);
      });
    };
    var avulsos = cen.servicos.filter(function (s) { return !bancoPaaS(s); });
    if (avulsos.length) {
      svc = '<div class="note" style="margin-top:24px;"><strong>Serviços adicionais:</strong> ' +
        esc(avulsos.map(function (s) {
          var it = s.itens.map(function (i) { return i.nome; }).join(', ');
          return s.descricao + (it ? ' (' + it + ')' : '');
        }).join(' · ')) + '.</div>';
    }

    /* O que saiu para tabela própria, na ordem em que aparece abaixo.
       Vírgula entre os itens e "e" antes do último. */
    var partes = [
      dbHosts.length ? (dbHosts.length === 1 ? 'a instância de banco gerenciado' : 'as ' + dbHosts.length + ' instâncias de banco gerenciado') : '',
      sqlHosts.length ? (sqlHosts.length === 1 ? 'a instância de SQL Server' : 'as ' + sqlHosts.length + ' instâncias de SQL Server') : '',
      my ? 'o MySQL HeatWave' : '',
      pg ? 'o PostgreSQL' : '',
      gpuHosts.length ? (gpuHosts.length === 1 ? 'a máquina com GPU' : 'as ' + gpuHosts.length + ' máquinas com GPU') : ''
    ].filter(Boolean);
    var lista = partes.length > 1
      ? partes.slice(0, -1).join(', ') + ' e ' + partes[partes.length - 1]
      : (partes[0] || '');
    var nSep = dbHosts.length + sqlHosts.length + (my ? 1 : 0) + (pg ? 1 : 0) + gpuHosts.length;
    var cenForte = '<strong style="font-weight:700;color:var(--ink);">' + esc(cen.nome.toUpperCase()) + '</strong>';

    /* Sem máquina de compute (ex.: cenário só com o banco gerenciado), a
       tabela de hosts sairia vazia e o texto falaria em "0 máquinas": o slide
       passa a descrever os serviços, e a primeira tabela é a do serviço. */
    var semCompute = hostsTab.length === 0;
    var titulo, lead;
    if (semCompute) {
      titulo = 'Recursos alocados por serviço';
      lead = 'O ' + cenForte + ' não tem máquinas de compute' +
        (lista ? ': o dimensionamento traz apenas ' + lista +
                 ', com os campos próprios de cada serviço no quadro abaixo.'
               : '.');
    } else {
      titulo = 'Recursos alocados por host';
      /* O total do cenário não descreve mais esta tabela sozinho: banco e GPU
         saíram para tabelas próprias, logo abaixo. */
      lead = (hostsTab.length === 1 ? 'A máquina' : 'As ' + hostsTab.length + ' máquinas') +
        ' de compute do ' + cenForte + ', com shape, sistema operacional, armazenamento e janela de operação.' +
        (lista ? ' ' + lista.charAt(0).toUpperCase() + lista.slice(1) + ' ' + (nSep === 1 ? 'aparece' : 'aparecem') +
                 ' em seguida, com os campos próprios de cada serviço.' : '');
    }

    return '<section id="' + id + '" class="slide"><div class="pad">' +
      '<div class="sec-label">' + esc(cen.nome) + ' — Hosts detalhados</div>' +
      '<h2>' + titulo + '</h2>' +
      '<p class="lead">' + lead + '</p>' +
      /* A tabela tem colunas demais para caber em toda tela; o wrapper rola na
         horizontal em vez de espremer as células. A primeira coluna fica presa
         na lateral: rolando, o leitor continua sabendo de que máquina é a linha. */
      '<style>' +
      '#' + id + ' .tw{overflow-x:auto;-webkit-overflow-scrolling:touch;}' +
      '#' + id + ' .tw table{min-width:100%;width:max-content;}' +
      '#' + id + ' .tw th:first-child,#' + id + ' .tw td:first-child{' +
      'position:sticky;left:0;z-index:1;background:var(--white);}' +
      '#' + id + ' .tw thead th:first-child{background:var(--blue);z-index:2;}' +
      '#' + id + ' .tw tr:nth-child(even) td:first-child{background:var(--b50);}' +
      '#' + id + ' .tw td,#' + id + ' .tw th{white-space:nowrap;}' +
      ((larga || dbCols.length > 10 || sqlLarga || my || pg) ? '#' + id + ' td,#' + id + ' th{padding-left:6px;padding-right:6px;}' : '') +
      '</style>' +
      (semCompute ? '' :
        '<div class="tw"><table' + (larga ? ' style="font-size:11.5px;"' : '') + '>' +
        '<thead>' + thead + '</thead>' +
        '<tbody>' + linhas + total + '</tbody></table></div>') +
      dbTabela + sqlTabela + mysqlTabela + pgTabela + gpuTabela + drTabela + cardsHtml + svc +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      esc(cen.nome.toUpperCase()) + ' — DETALHE</span></div></section>';
  }

  /* 3. Visão geral do cenário (KPIs) */
  function secVisao(cen, cfg, idx) {
    var id = 's_vis_' + idx, t = cen.totais;
    var kpis = [
      { v: t.hosts, l: 'Máquinas' },
      { v: nf(t.ocpu), l: 'OCPU' },
      { v: nf(t.ram), l: 'GB de RAM' },
      /* Disco e object separados: somados num "storage" único, o backup era
         lido como capacidade em uso. */
      { v: nf(t.disco), l: 'GB discos' },
      { v: nf(t.object), l: 'GB object' }
    ];
    var extra = [];
    if (t.windows) extra.push(t.windows + ' Windows');
    if (t.linux) extra.push(t.linux + ' Linux');
    if (t.usuarios) extra.push(nf(t.usuarios) + ' usuários TS');
    if (t.horas) extra.push(nf(t.horas) + ' horas de implantação');
    if (t.burstHosts) extra.push(nf(t.ocpuBurst) + ' OCPU burstable');
    if (t.dr && t.dr.replicas) extra.push(t.dr.replicas + (t.dr.replicas === 1 ? ' réplica' : ' réplicas') + ' em região de DR');
    else if (t.crrDiscos) extra.push(t.crrDiscos + (t.crrDiscos === 1 ? ' disco replicado' : ' discos replicados') + ' entre regiões');

    var dist = cen.grupos.map(function (g) {
      var pct = Math.round(g.hosts.length / t.hosts * 100);
      return '<div class="hrow"><span class="nm">' + esc(g.nome) + '</span>' +
        '<span class="track"><span class="fill" style="width:' + pct + '%"></span></span>' +
        '<span class="vv">' + g.hosts.length + '</span></div>';
    }).join('');

    var ocpuBars = cen.hosts.slice().sort(function (a, b) { return b.ocpu - a.ocpu; }).slice(0, 8);
    var maxO = Math.max.apply(null, ocpuBars.map(function (h) { return h.ocpu; }).concat([1]));
    var barsO = ocpuBars.map(function (h) {
      return '<div class="hrow"><span class="nm">' + esc(h.nome) + '</span>' +
        '<span class="track"><span class="fill" style="width:' + (h.ocpu / maxO * 100) + '%"></span></span>' +
        '<span class="vv">' + nf(h.ocpu) + '</span></div>';
    }).join('');

    return '<section id="' + id + '" class="slide dark"><div class="pad">' +
      '<div class="eyebrow" style="color:var(--cyan);">' + esc(cen.nome) + '</div>' +
      '<h2>' + esc(cen.descricao || 'Visão geral do cenário') + '</h2>' +
      '<p class="lead" style="color:#C5CDD4;">Dimensionamento consolidado do ambiente proposto na Oracle Cloud Infrastructure' +
      (extra.length ? ' — ' + esc(extra.join(' · ')) : '') + '.</p>' +
      /* O grid do modelo é fixo em 4 colunas; com 5 KPIs o último cairia
         sozinho numa segunda linha. */
      '<div class="kpis" style="grid-template-columns:repeat(' + kpis.length + ',1fr);gap:14px;">' +
      kpis.map(function (k) {
        return '<div class="kpi"><div class="v">' + k.v + '</div><div class="l">' + k.l + '</div></div>';
      }).join('') + '</div>' +
      '<div class="hbars" style="margin-top:34px;">' +
      '<div class="hbar-col"><h3 style="color:var(--cyan);">Máquinas por função</h3>' + dist + '</div>' +
      '<div class="hbar-col"><h3 style="color:var(--cyan);">OCPU por host</h3>' + barsO + '</div>' +
      '</div></div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;' +
      esc(cen.nome.toUpperCase()) + '</span></div></section>';
  }

  /* Serviços presentes em cada cenário, lidos do próprio dimensionamento.
     É a linha que resume o escopo: o que cada opção entrega além do compute. */
  function servicosDe(c) {
    var k = c.conectividade || {}, out = [];
    var grupo = function (id) {
      for (var i = 0; i < c.grupos.length; i++) if (c.grupos[i].id === id) return c.grupos[i];
      return null;
    };
    if (k.fastconnect)  out.push(['FastConnect', k.mpls ? 'link privado · MPLS' : 'link privado']);
    if (k.waf)          out.push(['WAF', k.wafBot ? 'bot management' : 'proteção de borda']);
    if (k.loadbalancer) out.push(['Load Balancer', k.lbCapacidade || 'distribuição de carga']);
    if (k.kubernetes || k.okeNodes) {
      var gk = grupo('k8s');
      out.push(['OKE', (k.okeNodes || (gk ? gk.hosts.length : 0)) + ' worker nodes']);
    }
    if (c.mysql) {
      out.push(['MySQL HeatWave', c.mysql.instancias + ' × ' + c.mysql.shape +
        (c.mysql.ha ? ' · HA' : '') + (c.mysql.heatwave ? ' · HeatWave ' + c.mysql.heatwaveNodes + ' nodes' : '')]);
    }
    var bm = c.hosts.filter(function (h) { return h.bareMetal; });
    if (bm.length) {
      out.push(['Bare Metal', bm.length + (bm.length === 1 ? ' servidor · ' : ' servidores · ') + esc(bm[0].shape)]);
    }
    if (c.postgres) {
      out.push(['PostgreSQL', c.postgres.nodes + (c.postgres.nodes === 1 ? ' nó · ' : ' nós · ') + c.postgres.shape +
        (c.postgres.ha ? ' · HA' : '')]);
    }
    if (c.devops) out.push(['DevOps', c.devops.itens.length + ' componentes · ' + nf(c.devops.horas) + 'h']);
    var gpu = c.hosts.filter(function (h) { return /GPU/i.test(h.shape || '') || Number(h.gpu) > 0; });
    if (gpu.length) {
      var placas = gpu.reduce(function (a, h) { return a + (Number(h.gpu) || 0); }, 0);
      out.push(['GPU', (placas || gpu.length) + (placas === 1 ? ' placa · ' : ' placas · ') + esc(gpu[0].shape)]);
    }
    var gdb = grupo('db');
    if (gdb) {
      /* O grupo "db" junta as duas famílias de banco, mas elas não são o mesmo
         produto: o Oracle é PaaS gerenciado e o SQL Server roda dentro de uma
         VM. Chamar os dois de "banco gerenciado" descreveria mal o escopo, e
         por isso cada um aparece com o seu próprio rótulo. */
      var hOra = gdb.hosts.filter(function (h) { return h.tipo === 'OraclePAAS'; });
      var hSql = gdb.hosts.filter(function (h) { return h.tipo === 'BDSQL'; });
      var qtd = function (n) { return n + (n === 1 ? ' instância' : ' instâncias'); };
      if (hOra.length) out.push(['Banco gerenciado', qtd(hOra.length)]);
      if (hSql.length) out.push(['SQL Server', qtd(hSql.length) + ' · IaaS']);
      if (!hOra.length && !hSql.length) out.push(['Banco de dados', qtd(gdb.hosts.length)]);
      /* Edição do banco: é o que separa as soluções de contingência — Data
         Guard exige Enterprise; na Standard, a alternativa é o Refreshable
         PDB. Sai do host (chave DbaaS) ou do bloco oracle_paas_data. */
      /* Só quando há banco Oracle: o bloco oracle_paas_data vem preenchido por
         padrão mesmo sem Oracle contratado, e lê-lo num cenário só de SQL
         Server anunciaria uma licença Oracle que não existe no escopo. */
      var pd = hOra.length ? ((c.bruto || {}).oracle_paas_data || {}) : {};
      var ed = '';
      for (var i = 0; i < hOra.length && !ed; i++) ed = hOra[i].edicaoDB || '';
      if (!ed && pd.db_licence) ed = String(pd.db_licence).replace(/\s*Edition\s*$/i, '');
      if (ed) {
        var ver = '';
        for (var j = 0; j < hOra.length && !ver; j++) ver = hOra[j].dbVersao || '';
        ver = ver || pd.db_version || '';
        /* "19c" basta na célula; o nome completo não cabe */
        var vc = (String(ver).match(/(\d+\s*c)/i) || [])[1] || '';
        out.push(['Licença do banco', 'Oracle ' + ed + ' Edition' + (vc ? ' · ' + vc : '')]);
      }
    }
    var td = (c.totais || {}).dr || {};
    if (k.fsdr) out.push(['Full Stack DR', td.fsdr ? nf(td.fsdr) + ' OCPU protegidas' : 'orquestração de DR']);
    if (k.crr) {
      var nd = (c.totais || {}).crrDiscos || 0;
      out.push(['Cross Region Replication', nd ? nd + (nd === 1 ? ' disco replicado' : ' discos replicados') : 'discos replicados']);
    }
    if (c.tsplus) out.push(['TSPlus', c.totais.usuarios ? nf(c.totais.usuarios) + ' usuários' : 'publicação de aplicações']);
    if (c.temAD)  out.push(['Active Directory', c.farm ? 'diretório · balancer do farm' : 'diretório']);
    /* A VPN não é alternativa ao FastConnect: é o acesso administrativo, e
       está presente em todo cenário — inclusive nos que têm link privado, onde
       as duas terminam no DRG. Com FastConnect ela fica restrita à
       administração; sem ele, carrega também a integração. */
    out.push(['VPN site-to-site', k.fastconnect ? 'administração' : 'administração e integração']);
    return out;
  }

  /* ---------------------------------------------------------------------
     Diferencial entre dois cenários.

     O comparativo lado a lado responde "quanto tem cada um"; não responde
     "o que muda se eu escolher o outro". Estas funções fazem a leitura de
     transição: casam os hosts pelo nome, e o que não casa entrou ou saiu.
     --------------------------------------------------------------------- */

  /* Nome canônico do host: o mesmo servidor costuma variar de sufixo entre
     cenários (SRVAPP01 / SRVAPP01-DR), e comparar a string crua transformaria
     um redimensionamento em "saiu um, entrou outro". */
  function chaveHost(h) {
    return String(h.nome || '')
      .toUpperCase()
      .replace(/[\s_.-]+/g, '')
      .replace(/(DR|PROD|PRD|HML|HOM)$/, '');
  }

  /* Storage do host: o total por máquina não existe pronto no parser. */
  /* Disco da máquina: boot volume, block volumes numerados e, no Base Database,
     as áreas de dados e recovery.

     Fora ficam o object storage, que é o backup desses discos (vai em btHost),
     e as chaves "BLOCK STORAGE <tier> PERFORMANCE", que são a SKU do tier
     cobrada sobre os mesmos GB. Qualquer uma somada aqui contaria em dobro. */
  function stHost(h) {
    return (h.boot || 0) + (h.block || 0) +
           (h.dataStorage || 0) + (h.recoveryStorage || 0);
  }

  /* Backup do host (object storage), mostrado à parte do disco. */
  function btHost(h) { return h.object || 0; }

  /* Função da máquina na coluna do diferencial. O grupo "out" é o balde do
     classificador — o host não casou com nenhum padrão de nome. Rotulá-lo
     "Outros serviços" numa linha de VM esconde que é justamente uma VM de
     compute; aqui o tipo do host diz mais do que o grupo. */
  function funcaoHost(h) {
    var g = h.grupo ? h.grupo.nome : '';
    if (!g || h.grupo.id === 'out') {
      if (h.tipo === 'OraclePAAS' || h.tipo === 'BDSQL') return 'Banco de dados';
      return 'Compute';
    }
    return g;
  }

  /* Delta formatado com sinal. Zero vira travessão: o leitor procura o que
     mudou, e um "+0" em cada linha atrapalha essa varredura. */
  function delta(de, para, fmt) {
    var d = (para || 0) - (de || 0);
    if (!d) return { txt: '—', sinal: 0, d: 0 };
    var f = fmt || nf;
    return { txt: (d > 0 ? '+' : '−') + f(Math.abs(d)), sinal: d > 0 ? 1 : -1, d: d };
  }

  /* Comparação de dois cenários: hosts que entraram, saíram e mudaram de
     tamanho, mais os serviços que aparecem ou desaparecem na transição. */
  function diffCenarios(de, para, servicosDe) {
    /* Fila por chave, não um host por chave: se dois hosts normalizarem para o
       mesmo nome, sobrescrever faria um deles sumir do diff sem aviso. Cada
       host do lado B consome um host do lado A; o que sobra entrou ou saiu. */
    var fila = function (hosts) {
      var m = {};
      hosts.forEach(function (h) {
        var k = chaveHost(h);
        (m[k] = m[k] || []).push(h);
      });
      return m;
    };
    var mDe = fila(de.hosts), mPara = fila(para.hosts);

    var entraram = [], sairam = [], mudaram = [];

    para.hosts.forEach(function (h) {
      var f = mDe[chaveHost(h)];
      var a = (f && f.length) ? f.shift() : null;
      if (!a) { entraram.push(h); return; }
      /* Mudou de tamanho, de shape, de janela ou de sistema operacional:
         qualquer um desses altera o custo e a operação da máquina. */
      var difs = [];
      if (a.ocpu !== h.ocpu) difs.push({ campo: 'OCPU', de: a.ocpu, para: h.ocpu, fmt: nf });
      if (a.ram !== h.ram) difs.push({ campo: 'RAM', de: a.ram, para: h.ram, fmt: gb });
      if (stHost(a) !== stHost(h)) difs.push({ campo: 'Disco', de: stHost(a), para: stHost(h), fmt: gb });
      if (btHost(a) !== btHost(h)) difs.push({ campo: 'Backup', de: btHost(a), para: btHost(h), fmt: gb });
      if (a.shape !== h.shape) difs.push({ campo: 'Shape', de: a.shape, para: h.shape, texto: true });
      if (a.janela !== h.janela) difs.push({ campo: 'Janela', de: a.janela, para: h.janela, texto: true });
      if ((a.burstable || '') !== (h.burstable || '')) {
        difs.push({ campo: 'Burstable', de: a.burstable ? 'base ' + a.burstable : 'regular',
                    para: h.burstable ? 'base ' + h.burstable : 'regular', texto: true });
      }
      if (a.so !== h.so) difs.push({ campo: 'S.O.', de: a.so, para: h.so, texto: true });
      if (difs.length) mudaram.push({ host: h, antes: a, difs: difs });
    });

    de.hosts.forEach(function (h) {
      var f = mPara[chaveHost(h)];
      if (f && f.length) { f.shift(); return; }
      sairam.push(h);
    });

    /* Serviços: mesma leitura de entrada e saída, sobre a lista que a tabela
       de serviços já monta para cada cenário. */
    var sDe = {}, sPara = {};
    servicosDe(de).forEach(function (s) { sDe[s[0]] = s[1]; });
    servicosDe(para).forEach(function (s) { sPara[s[0]] = s[1]; });

    var svEntraram = [], svSairam = [], svMudaram = [];
    Object.keys(sPara).forEach(function (k) {
      if (!(k in sDe)) svEntraram.push([k, sPara[k]]);
      else if (sDe[k] !== sPara[k]) svMudaram.push([k, sDe[k], sPara[k]]);
    });
    Object.keys(sDe).forEach(function (k) {
      if (!(k in sPara)) svSairam.push([k, sDe[k]]);
    });

    return {
      de: de, para: para,
      entraram: entraram, sairam: sairam, mudaram: mudaram,
      svEntraram: svEntraram, svSairam: svSairam, svMudaram: svMudaram
    };
  }

  /* Bloco visual de um diferencial: cabeçalho "A → B", faixa de deltas de
     capacidade e as listas do que entrou, saiu e mudou. */
  function blocoDiff(x) {
    var a = x.de.totais, b = x.para.totais;

    /* Faixa de capacidade: o número absoluto já está no comparativo acima;
       aqui o que importa é o movimento. */
    var METRICAS = [
      { l: 'Máquinas', de: a.hosts, para: b.hosts, fmt: nf },
      { l: 'OCPU', de: a.ocpu, para: b.ocpu, fmt: nf },
      { l: 'RAM', de: a.ram, para: b.ram, fmt: gb },
      /* Disco e backup separados: somados, um aumento de retenção pareceria
         aumento de capacidade em uso. */
      { l: 'Disco', de: a.disco, para: b.disco, fmt: gb },
      { l: 'Backup', de: a.backup, para: b.backup, fmt: gb },
      { l: 'Licenças SPLA', de: a.spla, para: b.spla, fmt: nf },
      { l: 'Horas de implantação', de: a.horas, para: b.horas, fmt: nf }
    ];
    var deltas = METRICAS.map(function (m) {
      var d = delta(m.de, m.para, m.fmt);
      var cor = d.sinal > 0 ? 'var(--blue)' : (d.sinal < 0 ? '#1B6B33' : '#8B949B');
      var rel = (m.de && d.d) ? ' <span style="font-size:10px;font-weight:600;color:#6B7680;">(' +
        (d.d > 0 ? '+' : '&minus;') + Math.round(Math.abs(d.d) / m.de * 100) + '%)</span>' : '';
      /* Estilo local: a classe .kpi do modelo tem fundo escuro, feita para os
         slides dark — aqui o slide é claro e o texto sumiria. */
      return '<div style="background:var(--rbg);padding:12px 14px;' +
        'border-left:3px solid ' + (d.sinal ? cor : 'var(--rline)') + ';">' +
        '<div style="color:' + cor + ';font-size:20px;font-weight:700;line-height:1.1;">' +
        esc(d.txt) + rel + '</div>' +
        '<div style="font-size:10px;font-weight:700;letter-spacing:.04em;' +
        'text-transform:uppercase;color:#3F4E59;margin-top:5px;">' + esc(m.l) + '</div>' +
        '<div style="font-size:10px;color:#6B7680;margin-top:2px;">' +
        esc(m.fmt(m.de)) + ' &rarr; ' + esc(m.fmt(m.para)) + '</div></div>';
    }).join('');

    /* Uma linha por host afetado. O badge diz a natureza da mudança e a
       última coluna diz exatamente o que mudou naquele host. */
    var linhas = [];

    x.entraram.forEach(function (h) {
      linhas.push('<tr><td><span class="badge conf">entrou</span></td>' +
        '<td class="vmname" style="font-weight:700;">' + esc(h.nome) + '</td>' +
        '<td>' + esc(funcaoHost(h)) + '</td>' +
        '<td style="color:#1B6B33;font-weight:600;">Máquina nova neste cenário &mdash; ' +
        esc(nf(h.ocpu)) + ' OCPU &middot; ' + esc(gb(h.ram)) +
        ' &middot; ' + esc(gb(stHost(h))) + ' de disco' +
        (btHost(h) ? ' &middot; ' + esc(gb(btHost(h))) + ' de backup' : '') +
        (h.shape ? ' &middot; ' + esc(h.shape) : '') + '</td></tr>');
    });

    x.sairam.forEach(function (h) {
      linhas.push('<tr><td><span class="badge susp">saiu</span></td>' +
        '<td class="vmname" style="font-weight:700;text-decoration:line-through;color:#6B7680;">' +
        esc(h.nome) + '</td>' +
        '<td>' + esc(funcaoHost(h)) + '</td>' +
        '<td style="color:#8A6D00;font-weight:600;">Removida &mdash; devolve ' +
        esc(nf(h.ocpu)) + ' OCPU &middot; ' + esc(gb(h.ram)) +
        ' &middot; ' + esc(gb(stHost(h))) + ' de disco' +
        (btHost(h) ? ' &middot; ' + esc(gb(btHost(h))) + ' de backup' : '') +
        '</td></tr>');
    });

    x.mudaram.forEach(function (m) {
      var det = m.difs.map(function (d) {
        if (d.texto) {
          return '<span style="white-space:nowrap;"><b>' + esc(d.campo) + ':</b> ' +
            esc(d.de || '—') + ' &rarr; <b>' + esc(d.para || '—') + '</b></span>';
        }
        var dd = delta(d.de, d.para, d.fmt);
        var cor = dd.sinal > 0 ? 'var(--blue)' : '#1B6B33';
        return '<span style="white-space:nowrap;"><b>' + esc(d.campo) + ':</b> ' +
          esc(d.fmt(d.de)) + ' &rarr; <b>' + esc(d.fmt(d.para)) + '</b> ' +
          '<span style="color:' + cor + ';font-weight:700;">' + esc(dd.txt) + '</span></span>';
      }).join('&nbsp;&nbsp;&middot;&nbsp;&nbsp;');
      linhas.push('<tr><td><span class="badge b50">alterou</span></td>' +
        '<td class="vmname" style="font-weight:700;">' + esc(m.host.nome) + '</td>' +
        '<td>' + esc(funcaoHost(m.host)) + '</td>' +
        '<td>' + det + '</td></tr>');
    });

    /* Serviços entram na mesma tabela: para quem lê a proposta, ligar um WAF
       ou trocar a edição do banco pesa tanto quanto uma máquina a mais. */
    x.svEntraram.forEach(function (s) {
      linhas.push('<tr><td><span class="badge conf">entrou</span></td>' +
        '<td class="vmname" style="font-weight:700;">' + esc(s[0]) + '</td>' +
        '<td>Serviço</td>' +
        '<td style="color:#1B6B33;font-weight:600;">Passa a compor o cenário &mdash; ' +
        esc(s[1]) + '</td></tr>');
    });
    x.svSairam.forEach(function (s) {
      linhas.push('<tr><td><span class="badge susp">saiu</span></td>' +
        '<td class="vmname" style="font-weight:700;text-decoration:line-through;color:#6B7680;">' +
        esc(s[0]) + '</td><td>Serviço</td>' +
        '<td style="color:#8A6D00;font-weight:600;">Deixa de ser contratado &mdash; era ' +
        esc(s[1]) + '</td></tr>');
    });
    x.svMudaram.forEach(function (s) {
      linhas.push('<tr><td><span class="badge b50">alterou</span></td>' +
        '<td class="vmname" style="font-weight:700;">' + esc(s[0]) + '</td>' +
        '<td>Serviço</td>' +
        '<td>' + esc(s[1]) + ' &rarr; <b>' + esc(s[2]) + '</b></td></tr>');
    });

    var total = x.entraram.length + x.sairam.length + x.mudaram.length +
                x.svEntraram.length + x.svSairam.length + x.svMudaram.length;

    /* Resumo em uma frase: quem lê a proposta quer a conclusão antes do
       detalhe, e a tabela pode ser longa. */
    var plural = function (n, um, muitos) { return n + ' ' + (n === 1 ? um : muitos); };
    var partes = [];
    if (x.entraram.length) partes.push(plural(x.entraram.length, 'máquina nova', 'máquinas novas'));
    if (x.sairam.length) partes.push(plural(x.sairam.length, 'máquina removida', 'máquinas removidas'));
    if (x.mudaram.length) partes.push(plural(x.mudaram.length, 'máquina redimensionada', 'máquinas redimensionadas'));
    if (x.svEntraram.length) partes.push(plural(x.svEntraram.length, 'serviço adicionado', 'serviços adicionados'));
    if (x.svSairam.length) partes.push(plural(x.svSairam.length, 'serviço retirado', 'serviços retirados'));
    if (x.svMudaram.length) partes.push(plural(x.svMudaram.length, 'serviço alterado', 'serviços alterados'));

    var resumo = partes.length
      ? partes.join(' · ')
      : 'Mesma composição de máquinas e serviços nos dois cenários.';

    var tabela = total
      ? '<table style="margin-top:14px;"><thead><tr>' +
        '<th style="width:78px;">Mudança</th><th style="width:150px;">Recurso</th>' +
        '<th style="width:160px;">Função</th><th>O que muda</th></tr></thead>' +
        '<tbody>' + linhas.join('') + '</tbody></table>'
      : '<div class="note" style="margin-top:14px;">Nenhuma diferença de composição entre os dois cenários: ' +
        'a distinção está apenas nos totais de capacidade acima.</div>';

    return '<div style="margin-top:26px;">' +
      '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">' +
      '<h3 style="font-size:14px;color:var(--blue);margin:0;">' +
      esc(x.de.nome) + ' &nbsp;&rarr;&nbsp; ' + esc(x.para.nome) + '</h3>' +
      '<span style="font-size:11px;color:#6B7680;font-weight:600;">' + esc(resumo) + '</span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-top:12px;">' +
      deltas + '</div>' +
      tabela + '</div>';
  }

  /* 4. Comparativo entre cenários (só quando houver 2+) */
  function secComparativo(cenarios, cfg) {
    var maxC = Math.max.apply(null, cenarios.map(function (c) { return c.totais.ocpu; }).concat([1]));
    /* O valor fica ACIMA da barra (fora da coluna colorida): dentro dela o texto
       branco desaparece sobre o ciano do cenário recomendado. */
    var bars = cenarios.map(function (c, i) {
      var t = c.totais, alt = Math.max(8, t.ocpu / maxC * 100);
      var rec = (cfg.recomendado === i) ? ' rec' : '';
      return '<div class="bar' + rec + '">' +
        '<div class="val" style="color:var(--blue);">' + nf(t.ocpu) + ' <span style="font-size:12px;font-weight:700;">OCPU</span></div>' +
        '<div class="col" style="height:' + alt + '%"></div>' +
        '<div class="lbl">' + esc(c.nome) + '</div>' +
        '<div class="sub">' + t.hosts + ' máquinas · ' + gb(t.ram) + '</div></div>';
    }).join('');

    /* Uma linha por serviço, alinhada entre as colunas: o leitor compara na
       horizontal o que cada cenário tem e o que não tem. */
    var universo = [];
    cenarios.forEach(function (c) {
      servicosDe(c).forEach(function (sv) {
        if (universo.indexOf(sv[0]) === -1) universo.push(sv[0]);
      });
    });
    var mapas = cenarios.map(function (c) {
      var m = {};
      servicosDe(c).forEach(function (sv) { m[sv[0]] = sv[1]; });
      return m;
    });

    var thead = '<tr><th>Serviço</th>' + cenarios.map(function (c, i) {
      return '<th style="text-align:center;' + (cfg.recomendado === i ? 'background:#0A337A;' : '') + '">' +
        esc(c.nome) + (cfg.recomendado === i ? ' <span style="font-weight:700;">· recomendado</span>' : '') + '</th>';
    }).join('') + '</tr>';

    /* A licença não é um serviço presente/ausente: é um atributo do banco, e o
       badge "sim" não diria nada. Essas linhas mostram só o valor. */
    var SEM_BADGE = { 'Licença do banco': 1 };
    var tbody = universo.map(function (nome) {
      return '<tr><td class="vmname" style="font-weight:700;">' + esc(nome) + '</td>' +
        mapas.map(function (m, i) {
          var rec = (cfg.recomendado === i) ? 'background:rgba(0,176,234,.05);' : '';
          if (!m[nome]) return '<td style="text-align:center;color:#C3C9D2;' + rec + '">—</td>';
          return SEM_BADGE[nome]
            ? '<td style="text-align:center;font-weight:700;color:var(--blue);' + rec + '">' +
              esc(m[nome]) + '</td>'
            : '<td style="text-align:center;' + rec + '"><span class="badge conf">sim</span>' +
              '<div style="font-size:10px;color:#6B7680;margin-top:3px;">' + esc(m[nome]) + '</div></td>';
        }).join('') + '</tr>';
    }).join('');

    var cols = cenarios.map(function (c, i) {
      var t = c.totais, rec = (cfg.recomendado === i) ? ' rec' : '';
      var itens = [
        t.hosts + ' máquinas provisionadas',
        nf(t.ocpu) + ' OCPU · ' + gb(t.ram) + ' de RAM',
        gb(t.disco) + ' em discos · ' + gb(t.object) + ' em object storage',
        t.ocpuRed ? nf(t.ocpuRed) + ' OCPU em janela reduzida' : 'Operação integral em 24h',
        t.spla ? nf(t.spla) + ' licenças SPLA' : 'Sem licenciamento Windows',
        t.horas ? nf(t.horas) + ' horas de implantação' : null
      ].filter(Boolean);
      return '<div class="scol' + rec + '">' +
        '<div class="tag" style="height:auto;min-height:15px;background:none;padding:0;margin:0 0 2px;">' +
        (cfg.recomendado === i ? 'Recomendado' : '&nbsp;') + '</div>' +
        '<h3>' + esc(c.nome) + '</h3>' +
        '<div class="st">' + esc(c.descricao || '') + '</div>' +
        '<ul>' + itens.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    }).join('');

    /* Diferencial: o comparativo acima mostra o tamanho de cada opção; estes
       blocos mostram a transição de uma para a outra — qual máquina entrou,
       qual saiu e o que mudou nas que ficaram. Comparamos pares consecutivos
       porque é assim que as opções são apresentadas (base, depois os degraus
       sobre ela); com dois cenários, é uma comparação só. */
    var diffs = [];
    for (var di = 1; di < cenarios.length; di++) {
      diffs.push(blocoDiff(diffCenarios(cenarios[di - 1], cenarios[di], servicosDe)));
    }
    /* Com três ou mais cenários, o salto do primeiro ao último não aparece na
       leitura par a par — e costuma ser a decisão real de quem compra. */
    if (cenarios.length > 2) {
      diffs.push(blocoDiff(diffCenarios(cenarios[0], cenarios[cenarios.length - 1], servicosDe)));
    }

    return '<section id="s_cenarios" class="slide"><div class="pad">' +
      '<div class="sec-label">Ambiente · Comparativo</div>' +
      '<h2>Comparativo entre os cenários</h2>' +
      '<p class="lead">Resumo das opções avaliadas: capacidade dimensionada e serviços que compõem cada cenário. ' +
      'Os slides seguintes detalham cada opção individualmente.</p>' +
      '<div class="scenbar" style="height:170px;">' + bars + '</div>' +
      '<div class="scen3" style="grid-template-columns:repeat(' + cenarios.length + ',1fr);">' + cols + '</div>' +
      '<h3 style="margin-top:30px;font-size:14px;color:var(--blue);">Serviços por cenário</h3>' +
      '<table style="margin-top:12px;"><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table>' +
      '<h3 style="margin-top:34px;font-size:14px;color:var(--blue);">Diferencial entre os cenários</h3>' +
      '<p class="lead" style="margin-top:6px;">O que muda ao passar de uma opção para a outra: recursos que entram, ' +
      'recursos que saem e máquinas que mudam de tamanho.</p>' +
      diffs.join('') +
      '<div class="note" style="margin-top:18px;">Capacidade, serviços, horas e o diferencial saem do dimensionamento de cada cenário. ' +
      'As máquinas são casadas pelo nome; o detalhamento completo está nos slides de cada opção.</div>' +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;COMPARATIVO</span></div></section>';
  }

  /* 5. Serviços de implantação */
  function secImplantacao(cenarios, cfg) {
    var horas = Math.max.apply(null, cenarios.map(function (c) { return c.totais.horas; }).concat([0]));
    var tem = function (re) {
      return cenarios.some(function (c) {
        return c.hosts.some(function (h) { return re.test(h.nome) || re.test(h.tipo); });
      });
    };
    var cards = [];
    cards.push(['Provisionamento da tenancy',
      ['Criação de compartments, políticas IAM e grupos', 'VCN, subnets, route tables e security lists',
       'Budget, tags de rateio e alertas de consumo'], 'exec']);
    cards.push(['Deploy das instâncias',
      ['Criação das VMs conforme shape e storage dimensionados',
       'Boot volume, block volumes e política de backup',
       'Hardening básico e agente de monitoração'], 'exec']);
    if (tem(/AD|DIRETORIO/i)) {
      cards.push(['Active Directory',
        ['Instalação e configuração do AD na OCI', 'Configuração de DNS e OUs, grupos e GPOs',
         'Análise de saúde do ambiente atual'], 'exec']);
    }
    if (tem(/OraclePAAS|BDSQL|BANCO/i)) {
      cards.push(['Banco de dados',
        ['Provisionamento do serviço gerenciado de banco',
         'Migração de dados e validação de integridade',
         'Rotina de backup e janela de manutenção'], 'exec']);
    }
    if (tem(/TS/i)) {
      cards.push(['Publicação de aplicações',
        ['Instalação do farm de terminal service', 'Licenciamento e balanceamento de sessões',
         'Testes de acesso por perfil de usuário'], 'exec']);
    }
    if (tem(/FW|FORTI|VPN/i)) {
      cards.push(['Rede e segurança',
        ['Deploy do firewall e regras de perímetro', 'Túnel VPN site-to-site e rotas',
         'Validação de conectividade fim a fim'], 'exec']);
    }
    var algum = function (f) { return cenarios.some(function (c) { return f(c.conectividade || {}); }); };
    if (algum(function (c) { return c.waf || c.loadbalancer; })) {
      cards.push(['Publicação e proteção de borda',
        ['Provisionamento do Load Balancer e health checks',
         'Políticas de WAF, bot management e certificado',
         'Publicação dos domínios e testes de carga'], 'exec']);
    }
    if (algum(function (c) { return c.fsdr || c.crr; })) {
      cards.push(['Disaster Recovery entre regiões',
        ['Replicação cross-region dos volumes, agrupados por máquina',
         'DR Protection Groups nas duas regiões e associação entre eles',
         'Planos de switchover e failover, com drill de validação'], 'exec']);
    }
    if (algum(function (c) { return c.kubernetes; })) {
      cards.push(['Cluster Kubernetes (OKE)',
        ['Criação do cluster e node pools', 'Integração com registry e storage',
         'Deploy dos workloads e validação'], 'exec']);
    }
    if (cenarios.some(function (c) { return c.mysql; })) {
      cards.push(['MySQL HeatWave',
        ['Provisionamento do DB System, alta disponibilidade e backup',
         'Migração dos dados e validação de integridade',
         'HeatWave Cluster e Lakehouse, quando contratados'], 'exec']);
    }
    if (cenarios.some(function (c) { return c.hosts.some(function (h) { return h.bareMetal; }); })) {
      cards.push(['Servidor Bare Metal',
        ['Provisionamento do servidor dedicado no shape dimensionado',
         'Instalação do sistema operacional, drivers e volumes',
         'Plano de manutenção e redundância entre fault domains'], 'exec']);
    }
    if (cenarios.some(function (c) { return c.postgres; })) {
      cards.push(['PostgreSQL',
        ['Provisionamento do DB System, réplicas e performance tier',
         'Migração dos dados e validação de integridade',
         'Política de backup e cópia para outra região'], 'exec']);
    }
    if (cenarios.some(function (c) { return c.devops; })) {
      cards.push(['Esteira DevOps',
        ['Repositório Git, build e deployment pipelines', 'Registro de imagens (OCIR) e GitOps com Argo CD',
         'Segredos no OCI Vault e certificados TLS'], 'exec']);
    }

    var html = cards.map(function (c, i) {
      return '<div class="impl-card"><div class="top"><span class="n">' + (i + 1) + '</span>' +
        '<h3>' + esc(c[0]) + '</h3><span class="rbadge ' + c[2] + '">Incluso</span></div>' +
        '<ul>' + c[1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    }).join('');

    var resumo = horas
      ? '<div class="impl-card impl-wide"><div class="top"><span class="n">' + nf(horas) + 'h</span>' +
        '<h3>Total de horas de implantação</h3></div>' +
        '<ul><li>Estimativa consolidada a partir do dimensionamento.</li>' +
        '<li>Execução em janela acordada com o cliente, com validação a cada etapa concluída.</li></ul></div>'
      : '';

    return '<section id="s_impl" class="slide"><div class="pad">' +
      '<div class="sec-label">Ambiente · Implantação</div>' +
      '<h2>Serviços de implantação inclusos</h2>' +
      '<p class="lead">Escopo de serviços executados pela CCM Tecnologia na entrega do ambiente.</p>' +
      '<div class="impl">' + html + resumo + '</div>' +
      '</div><div class="foot"><span>' + esc(cfg.clienteUp) + '&nbsp;&nbsp;|&nbsp;&nbsp;IMPLANTAÇÃO</span></div></section>';
  }

  /* ---------- sumário (TOC) ---------- */
  function secSumario(nav, cfg, temOCI, temAmb) {
    if (temAmb === false) {
      /* apresentação só institucional: uma coluna, sem o ambiente */
      var itensSo = nav.map(function (n, i) {
        var sub = (i === 0 || nav[i - 1].grupo !== n.grupo) && n.grupo && !/^0\d · /.test(n.grupo)
          ? '<div class="toc-sub">' + esc(n.grupo) + '</div>' : '';
        return sub + '<a class="itm" href="#' + n.id + '"><span>' + esc(n.titulo) +
               '</span><span class="ar">&rarr;</span></a>';
      }).join('');
      return '<section id="s_sumario" class="slide"><div class="pad">' +
        '<div class="eyebrow">Roteiro</div><h2>Roteiro da apresentação</h2>' +
        '<p class="lead">A plataforma Oracle Cloud Infrastructure e os serviços apresentados a ' +
        esc(cfg.cliente) + '.</p>' +
        '<div class="toc toc-solo"><div class="toc-group">' +
        '<a class="grp" href="#' + (temOCI ? 's_sec_cloud' : (nav[0] ? nav[0].id : 's_sumario')) +
        '"><span class="gn">01</span><span>Cloud — Oracle Cloud Infrastructure</span></a>' +
        itensSo + '</div></div></div><div class="foot"><span>' + esc(cfg.clienteUp) +
        '&nbsp;&nbsp;|&nbsp;&nbsp;ROTEIRO</span><span>01</span></div></section>';
    }
    /* O roteiro reaproveita os rótulos de grupo da navegação: a coluna 01 reúne
       o que é institucional (OCI e banco) e a 02, o ambiente do cliente. */
    var grupoAmb = (temOCI ? '02' : '01') + ' · Ambiente ' + cfg.cliente;
    /* pertence à coluna do ambiente tudo que é do cenário (sub), o próprio
       bloco do ambiente e a implantação; o resto é institucional */
    var doAmb = nav.filter(function (n) {
      return n.sub || n.grupo === grupoAmb || n.grupo === 'Implantação';
    });
    var doInst = nav.filter(function (n) { return doAmb.indexOf(n) === -1; });

    /* dentro da coluna, subtítulos marcam a mudança de bloco (cada cenário,
       o banco) para o leitor não perder a referência */
    var itens = function (lista) {
      var out = [], atual = null;
      lista.forEach(function (n) {
        if (n.grupo !== atual) {
          atual = n.grupo;
          /* o rótulo da própria seção já está no cabeçalho da coluna; os
             demais blocos (cada cenário, o banco, a implantação) recebem
             um subtítulo para não se misturarem */
          if (n.grupo && !n.mudo && n.grupo !== grupoAmb && !/^0\d · /.test(n.grupo)) {
            out.push('<div class="toc-sub">' + esc(n.grupo) + '</div>');
          }
        }
        out.push('<a class="itm" href="#' + n.id + '"><span>' + esc(n.titulo) +
                 '</span><span class="ar">&rarr;</span></a>');
      });
      return out.join('');
    };
    var col = function (lista, num, titulo, anchor) {
      return '<div class="toc-group">' +
        '<a class="grp" href="#' + anchor + '"><span class="gn">' + num + '</span><span>' + esc(titulo) + '</span></a>' +
        itens(lista) + '</div>';
    };
    /* sem nenhuma seção da OCI marcada, o roteiro tem uma coluna só e o
       ambiente assume a numeração 01 */
    var lead = temOCI
      ? 'Duas seções: a plataforma Oracle Cloud Infrastructure e o ambiente ' + esc(cfg.cliente) +
        ', com a arquitetura e os hosts de cada cenário avaliado.'
      : 'Ambiente ' + esc(cfg.cliente) + ': a arquitetura e os hosts de cada cenário avaliado.';
    var cols = (temOCI || doInst.length)
      ? col(doInst, '01', 'Cloud — Oracle Cloud Infrastructure', temOCI ? 's_sec_cloud' : doInst[0].id) +
        col(doAmb, '02', 'Ambiente ' + cfg.cliente, 's_sec_amb')
      : col(doAmb, '01', 'Ambiente ' + cfg.cliente, 's_sec_amb');
    return '<section id="s_sumario" class="slide"><div class="pad">' +
      '<div class="eyebrow">Roteiro</div><h2>Roteiro da apresentação</h2>' +
      '<p class="lead">' + lead + '</p>' +
      '<div class="toc' + ((temOCI || doInst.length) ? '' : ' toc-solo') + '">' + cols +
      '</div></div><div class="foot"><span>' + esc(cfg.clienteUp) +
      '&nbsp;&nbsp;|&nbsp;&nbsp;ROTEIRO</span><span>01</span></div></section>';
  }

  /* ---------- sidebar ---------- */
  /* A navegação é montada a partir do rótulo que cada item carrega em `grupo`:
     os itens saem na ordem em que foram empilhados e um cabeçalho é emitido
     sempre que o rótulo muda. Assim seções e cenários ficam separados sem que
     esta função precise conhecer a estrutura do deck. */
  function sidebar(nav, tpl, cfg) {
    var link = function (n) {
      return '<a href="#' + n.id + '" class="nav-link' + (n.sub ? ' sb-sub' : '') + '">' +
        '<span>' + esc(n.curto || n.titulo) + '</span></a>';
    };
    var out = [], atual = null;
    nav.forEach(function (n) {
      /* `secao` abre o bloco da seção mesmo quando o item pertence a um
         subgrupo (um cenário): sem isso, com um cenário só o cabeçalho
         "02 · Ambiente ..." nunca apareceria. */
      if (n.secao && n.secao !== atual) {
        out.push('<div class="sb-group">' + esc(n.secao) + '</div>');
        atual = n.secao;
      }
      var g = n.grupo || '';
      if (g !== atual) {
        atual = g;
        /* `mudo` = grupo que serve só para agrupar, sem render de cabeçalho:
           com um cenário só, repetir o nome dele sob o rótulo da seção é ruído */
        if (g && !n.mudo) {
          out.push('<div class="sb-group' + (n.sub ? ' sb-group-sub' : '') + '">' + esc(g) + '</div>');
        }
      }
      out.push(link(n));
    });
    return '<aside class="sidebar" id="sidebar" aria-label="Índice da apresentação">' +
      /* a logo é também o atalho de volta à capa */
      '<div class="sb-head"><a href="#s0" class="sb-logo" id="sbLogo" title="Voltar à capa" ' +
      'aria-label="Voltar à capa"><img src="' + tpl.logo + '" alt="CCM"></a>' +
      '<button class="sb-collapse" id="sbCollapse" type="button" ' +
      'title="Recolher menu (tecla M)" aria-label="Recolher menu" ' +
      'aria-expanded="true">' + ICONE.painel + '</button></div>' +
      '<div class="sb-client">' + esc(cfg.cliente) + '</div>' +
      '<nav class="sb-nav">' +
      '<a href="#s0" class="nav-link"><span>Capa</span></a>' +
      '<a href="#s_sumario" class="nav-link"><span>Roteiro</span></a>' +
      out.join('') +
      '</nav>' +
      '<div class="sb-foot">Engenharia CCM | 2026</div>' +
      '<div class="sb-edge" id="sbEdge" title="Recolher menu (tecla M)"></div>' +
      '</aside>';
  }

  /* Controles flutuantes da leitura contínua: barra de progresso no topo e,
     embaixo, uma pílula com o slide atual e os atalhos para o anterior e o
     próximo — a página rola livre, e a pílula só ajuda a pular de slide. */
  function barraDeck(tpl, cfg) {
    var bt = function (id, ico, rotulo) {
      return '<button type="button" class="deck-btn" id="' + id + '" ' +
        'title="' + rotulo + '" aria-label="' + rotulo + '">' + ico + '</button>';
    };
    return '<div class="deck-progress"><span id="deckProgress"></span></div>' +
      '<div class="deck-bar" role="toolbar" aria-label="Navegação entre slides">' +
      bt('deckPrev', ICONE.esq, 'Slide anterior (←)') +
      '<div class="deck-info"><span class="deck-count" id="deckCount">01 / 01</span>' +
      '<span class="deck-title" id="deckTitle"></span></div>' +
      bt('deckNext', ICONE.dir, 'Próximo slide (→)') +
      '<span class="deck-sep"></span>' +
      bt('deckFull', ICONE.tela, 'Tela cheia (F)') +
      '</div>';
  }

  /* Ícones do Lucide (biblioteca do design system CCM), em SVG inline para o
     HTML continuar sem dependência externa. */
  var svgIco = function (d) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  };
  var ICONE = {
    painel: svgIco('<rect width="18" height="18" x="3" y="3" rx="2"/>' +
      '<path class="sb-ln-esq" d="M9 3v18"/><path class="sb-ln-dir" d="M15 3v18"/>'),
    esq: svgIco('<path d="m15 18-6-6 6-6"/>'),
    dir: svgIco('<path d="m9 18 6-6-6-6"/>'),
    baixo: svgIco('<path d="m6 9 6 6 6-6"/>'),
    fechar: svgIco('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    lista: svgIco('<path d="M3 12h18"/><path d="M3 6h18"/><path d="M3 18h18"/>'),
    tela: svgIco('<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/>' +
      '<path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>')
  };

  /* ---------- CSS da leitura contínua (substitui a navbar do modelo) ----------
     Todos os slides em sequência, rolando a página inteira, com o índice na
     sidebar recolhível. Cada slide é um cartão sobre um fundo escuro, entra
     com um leve fade ao aparecer na tela, e a pílula flutuante mostra em que
     slide se está. Na impressão tudo volta ao branco, um slide por página. */
  var SIDEBAR_CSS = [
    '<style>',
    ':root{--sbw:256px;--sbw-min:52px;--pg-bg:#0A151C;}',
    'html{scroll-behavior:smooth;}',
    'body{padding-top:0 !important;padding-left:var(--sbw);transition:padding-left .22s ease;',
    '  background:radial-gradient(1100px 560px at 75% -8%,rgba(0,176,234,.13),transparent 62%),',
    '  linear-gradient(180deg,#0F202A 0%,var(--pg-bg) 38%) fixed;background-color:var(--pg-bg);}',
    '.navbar{display:none !important;}',

    /* ---- slides como cartões ---- */
    '.deck-stage{padding:44px 44px 130px;}',
    '.deck-stage>.slide{max-width:1240px;margin:0 auto 44px !important;border-radius:14px;overflow:hidden;',
    '  box-shadow:0 26px 64px rgba(0,0,0,.42),0 0 0 1px rgba(255,255,255,.06);scroll-margin-top:28px;}',
    '.deck-stage>.slide:focus{outline:none;}',
    /* texto de abertura ocupa a largura toda do slide (o template limita a 760px) */
    '.lead{max-width:none !important;}',
    /* entrada suave ao rolar; termina sem transform, para o zoom da arquitetura
       (position:fixed) continuar cobrindo a tela */
    '.js-rv .deck-stage>.slide{opacity:0;transform:translateY(28px);',
    '  transition:opacity .6s ease,transform .6s cubic-bezier(.2,.7,.2,1);}',
    '.js-rv .deck-stage>.slide.in{opacity:1;transform:none;}',
    '@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto;}',
    '  .js-rv .deck-stage>.slide{opacity:1;transform:none;transition:none;}}',

    /* ---- progresso de leitura ---- */
    '.deck-progress{position:fixed;top:0;left:var(--sbw);right:0;height:3px;z-index:220;',
    '  background:rgba(255,255,255,.05);transition:left .22s ease;}',
    'body.sb-collapsed .deck-progress{left:var(--sbw-min);}',
    '.deck-progress span{display:block;height:100%;width:0;background:linear-gradient(90deg,#0A6FB8,var(--cyan));',
    '  box-shadow:0 0 10px rgba(0,176,234,.55);}',

    /* ---- pílula flutuante ---- */
    '.deck-bar{position:fixed;bottom:22px;left:calc((100% + var(--sbw)) / 2);transform:translateX(-50%);',
    '  z-index:230;display:flex;align-items:center;gap:6px;padding:6px;border-radius:999px;',
    '  background:rgba(10,21,28,.78);border:1px solid rgba(255,255,255,.1);',
    '  -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 12px 32px rgba(0,0,0,.4);',
    '  font-family:var(--font);transition:left .22s ease;}',
    'body.sb-collapsed .deck-bar{left:calc((100% + var(--sbw-min)) / 2);}',
    '.deck-info{display:flex;align-items:baseline;gap:10px;min-width:200px;max-width:40vw;padding:0 8px;}',
    '.deck-count{font-size:12px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;white-space:nowrap;}',
    '.deck-title{font-size:12px;color:#9BA4AB;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.deck-sep{width:1px;height:20px;background:rgba(255,255,255,.12);margin:0 2px;}',
    '.deck-btn{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;',
    '  padding:0;border:none;border-radius:999px;cursor:pointer;background:transparent;color:#C5CDD4;',
    '  transition:background-color .15s,color .15s,opacity .15s;}',
    '.deck-btn:hover:not(:disabled){background:rgba(0,176,234,.16);color:var(--cyan);}',
    '.deck-btn:focus-visible{outline:2px solid var(--cyan);outline-offset:2px;}',
    '.deck-btn:disabled{opacity:.28;cursor:default;}',
    '.deck-btn svg{display:block;}',

    /* ---- sidebar ---- */
    '.sidebar{position:fixed;top:0;left:0;bottom:0;width:var(--sbw);z-index:200;',
    '  overscroll-behavior:contain;transition:width .22s ease;',
    '  background:linear-gradient(180deg,#0E1D26 0%,#08131A 100%);display:flex;flex-direction:column;overflow:hidden;',
    '  box-shadow:1px 0 0 rgba(255,255,255,.07);}',
    '.sb-head{padding:22px 18px 14px 22px;flex-shrink:0;display:flex;align-items:center;',
    '  justify-content:space-between;gap:10px;}',
    '.sb-collapse{flex-shrink:0;width:32px;height:32px;padding:0;border:none;cursor:pointer;',
    '  background:transparent;color:#9BA4AB;border-radius:8px;display:flex;align-items:center;',
    '  justify-content:center;transition:.15s;}',
    '.sb-collapse:hover{background:rgba(255,255,255,.08);color:var(--cyan);}',
    '.sb-collapse svg{display:block;}',
    /* linha do ícone: à esquerda aberto, à direita recolhido */
    '.sb-collapse .sb-ln-dir{display:none;}',
    'body.sb-collapsed .sb-collapse .sb-ln-esq{display:none;}',
    'body.sb-collapsed .sb-collapse .sb-ln-dir{display:inline;}',
    '.sb-logo{display:block;flex-shrink:1;min-width:0;border-radius:3px;outline-offset:3px;transition:opacity .15s;}',
    '.sb-logo:hover{opacity:.8;}',
    '.sb-logo:focus-visible{outline:2px solid var(--cyan);}',
    /* a borda direita da barra também recolhe/expande */
    '.sb-edge{position:absolute;top:0;right:0;bottom:0;width:6px;cursor:ew-resize;z-index:5;',
    '  transition:background-color .15s;}',
    '.sb-edge:hover{background:rgba(0,176,234,.45);}',
    'body.sb-collapsed{padding-left:var(--sbw-min);}',
    'body.sb-collapsed .sidebar{width:var(--sbw-min);}',
    'body.sb-collapsed .sidebar .sb-client,body.sb-collapsed .sidebar .sb-nav,',
    'body.sb-collapsed .sidebar .sb-foot,body.sb-collapsed .sidebar .sb-head .sb-logo{display:none;}',
    'body.sb-collapsed .sb-head{padding:16px 0;justify-content:center;}',
    '.sb-head img{max-height:26px;max-width:150px;width:auto;height:auto;object-fit:contain;display:block;}',
    '.sb-client{padding:0 20px 16px;font-size:11px;font-weight:900;letter-spacing:.14em;',
    '  text-transform:uppercase;color:var(--cyan);border-bottom:1px solid rgba(255,255,255,.1);flex-shrink:0;}',
    /* `overscroll-behavior:contain` impede que a rolagem do menu, ao chegar ao
       fim da lista, continue na página atrás dele. */
    '.sb-nav{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:10px 0 20px;scrollbar-width:thin;',
    '  scrollbar-color:rgba(255,255,255,.18) transparent;}',
    '.sb-nav::-webkit-scrollbar{width:6px;}',
    '.sb-nav::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:3px;}',
    '.sb-group{padding:16px 20px 7px;font-size:9px;font-weight:900;letter-spacing:.14em;',
    '  text-transform:uppercase;color:#5E6B75;}',
    '.sb-nav a{display:block;padding:8px 20px 8px 20px;color:#9BA4AB;font-size:11.5px;',
    '  font-weight:500;text-decoration:none;line-height:1.35;border-left:2px solid transparent;transition:.15s;}',
    '.sb-nav a:hover{color:#fff;background:rgba(255,255,255,.05);}',
    '.sb-nav a.active{color:var(--cyan);border-left-color:var(--cyan);background:rgba(0,176,234,.07);font-weight:700;}',
    /* itens de um cenário ficam recuados sob o seu cabeçalho */
    /* cabeçalho de um cenário: recuado sob o rótulo da seção */
    '.sb-group.sb-group-sub{padding-left:28px;padding-top:12px;color:#7C8894;',
    '  text-transform:none;letter-spacing:.04em;font-size:9.5px;}',
    '.sb-nav a.sb-sub{padding-left:32px;font-size:11px;}',
    '.sb-nav a.sb-sub::before{content:"";position:absolute;left:20px;top:50%;width:5px;height:1px;background:rgba(255,255,255,.22);}',
    '.sb-nav a.sb-sub{position:relative;}',
    /* subtítulo dentro de uma coluna do roteiro */
    '.toc-sub{margin:14px 0 4px;font-size:9.5px;font-weight:900;letter-spacing:.12em;',
    '  text-transform:uppercase;color:var(--blue);}',
    '.sb-foot{padding:12px 20px;font-size:9px;letter-spacing:.12em;text-transform:uppercase;',
    '  color:#5E6B75;border-top:1px solid rgba(255,255,255,.1);flex-shrink:0;}',
    '.slide{scroll-margin-top:20px;}',

    /* ---- hosts por função ----
       O grid de 3 colunas do modelo alinha os cards pelo topo: como cada função
       tem um número diferente de máquinas, sobra um vão embaixo das colunas
       curtas. Em colunas CSS os cards fluem um sob o outro e preenchem o espaço,
       e a contagem de colunas acompanha a largura útil do slide. */
    '.mfn{display:block !important;column-count:3;column-gap:18px;margin-top:26px;}',
    /* O card não se divide: um fragmento sem o seu cabeçalho na coluna seguinte
       não diria a que função as máquinas pertencem. */
    '.mfn>.mfn-card{break-inside:avoid;page-break-inside:avoid;',
    '  display:inline-block;width:100%;margin:0 0 18px;vertical-align:top;}',
    /* Um card com muitas máquinas é o que estica a coluna e deixa vão embaixo
       das outras. Passando de 6 máquinas, a lista dele vira duas colunas: o card
       fica com cerca de metade da altura e o conjunto se acomoda sem sobra. */
    '.mfn>.mfn-card.mfn-2col .mfn-m{break-inside:avoid;}',
    '.mfn>.mfn-card.mfn-2col{column-count:1;}',
    '.mfn-lista-2col{column-count:2;column-gap:18px;}',
    '.mfn-lista-2col .mfn-m{break-inside:avoid;page-break-inside:avoid;}',
    /* a primeira linha de cada coluna não deve exibir o traço divisor do topo */
    '.mfn-lista-2col .mfn-m:first-of-type{border-top:1px solid #E1E7F1;}',
    '@media(max-width:1500px){.mfn{column-count:2;}}',
    '@media(max-width:1000px){.mfn{column-count:1;}}',
    /* na impressão mantém as 3 colunas e nenhum card partido entre páginas */
    '@media print{.mfn{column-count:3;}',
    '  .mfn>.mfn-card{break-inside:avoid;page-break-inside:avoid;}}',

    /* roteiro com uma seção só: coluna única, largura contida para as linhas
       não ficarem esticadas de ponta a ponta */
    '.toc.toc-solo{grid-template-columns:1fr;max-width:620px;}',

     /* ---- slide de arquitetura ----
       A caixa usa a altura disponível do slide; o SVG continua inteiro e
       proporcional dentro dela, sem empurrar o rodapé para fora da tela. */
    '.slide-arq{height:calc(100vh - 28px);display:flex;flex-direction:column;overflow:hidden;}',
     '.slide-arq .pad{flex:1;min-height:0;display:flex;flex-direction:column;padding-bottom:24px;}',
     '.slide-arq .lead{flex-shrink:0;}',
     '.arq-box{position:relative;flex:1;min-height:0;overflow:hidden;margin-top:18px;background:#fff;',
     '  border:1px solid var(--rline);border-radius:6px;padding:8px;box-shadow:0 2px 12px rgba(12,25,33,.10);}',
    '.arq-img{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;',
     '  margin:0 auto;image-rendering:-webkit-optimize-contrast;cursor:zoom-in;transform-origin:center center;',
     '  transition:transform .12s ease-out;user-select:none;}',
    /* botão de ampliar: abre o diagrama em tela cheia, para leitura de detalhe */
    '.arq-zoom{position:absolute;top:20px;right:20px;background:rgba(12,25,33,.86);color:#fff;',
    '  border:none;padding:8px 14px;font-family:var(--font);font-size:10.5px;font-weight:700;',
    '  letter-spacing:.08em;text-transform:uppercase;cursor:pointer;border-radius:3px;',
    '  opacity:0;transition:.15s;}',
    '.arq-box:hover .arq-zoom{opacity:1;}',
    '.arq-zoom:hover{background:var(--cyan);color:var(--ink);}',
    /* estado ampliado: overlay escuro com o diagrama em tela cheia */
     '.arq-box.zoom{position:fixed;inset:0;z-index:400;margin:0;border:none;border-radius:0;',
     '  background:rgba(8,16,22,.97);padding:56px 40px;display:flex;align-items:center;',
     '  justify-content:center;box-shadow:none;cursor:default;}',
     /* No overlay a imagem pode ultrapassar a janela por transform, permitindo
       ampliar e deslocar sem alterar o tamanho do slide. */
     '.arq-box.zoom .arq-img{width:100%;height:100%;max-width:100%;max-height:100%;',
     '  object-fit:contain;cursor:grab;transition:none;}',
     '.arq-box.zoom .arq-img.dragging{cursor:grabbing;}',
    '.arq-box.zoom .arq-zoom{opacity:1;top:22px;right:26px;}',
    '@media(max-width:1100px){.slide-arq{height:calc(100vh - 88px);}}',
    '@media print{.arq-zoom{display:none;}',
    '  .slide-arq{height:auto;min-height:0;overflow:visible;}.slide-arq .pad{display:block;}',
    '  .arq-box{height:auto;overflow:visible;}.arq-img{height:auto;max-height:none;}',
    '  .arq-box.zoom{position:static;background:none;padding:0;}}',

    /* barras horizontais dentro de slide escuro: o trilho claro do modelo
       (#EEF2F8) destoa sobre o fundo ink — aqui ele vira translúcido. */
    '.dark .hrow .nm{color:#9BA4AB;}',
    '.dark .hrow .track{background:rgba(255,255,255,.09);}',
    '.dark .hrow .fill{background:var(--cyan);}',
    '.dark .hrow .vv{color:#fff;}',

    /* ---- telas menores: sidebar vira gaveta aberta pelo botão de menu ---- */
    '.sb-toggle{display:none;position:fixed;top:12px;left:12px;z-index:300;width:42px;height:42px;',
    '  border:1px solid rgba(255,255,255,.12);border-radius:10px;background:rgba(10,21,28,.85);color:#fff;',
    '  font-size:18px;cursor:pointer;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);}',
    '@media(max-width:1100px){',
    '  body,body.sb-collapsed{padding-left:0;}',
    '  .sidebar,body.sb-collapsed .sidebar{width:var(--sbw);transform:translateX(-100%);transition:transform .22s;}',
    '  .sidebar.open,body.sb-collapsed .sidebar.open{transform:none;box-shadow:12px 0 40px rgba(0,0,0,.45);}',
    '  .sb-collapse,.sb-edge{display:none;}',
    '  body.sb-collapsed .sidebar .sb-client,body.sb-collapsed .sidebar .sb-nav,',
    '  body.sb-collapsed .sidebar .sb-foot,body.sb-collapsed .sidebar .sb-head .sb-logo{display:block;}',
    '  body.sb-collapsed .sb-head{padding:22px 18px 14px 22px;justify-content:space-between;}',
    '  .sb-toggle{display:block;}',
    '  .deck-progress,body.sb-collapsed .deck-progress{left:0;}',
    '  .deck-bar,body.sb-collapsed .deck-bar{left:50%;}',
    '  .deck-stage{padding:66px 14px 110px;}',
    '  .deck-stage>.slide{border-radius:10px;margin-bottom:24px !important;}',
    '}',
    '@media(max-width:640px){.deck-title{display:none;}.deck-info{min-width:0;}',
    '  .pad{padding:32px 22px;}.foot{padding:14px 22px;}}',

    /* ---- impressão / PDF: fundo branco, um slide por página ---- */
    '@media print{html{scroll-behavior:auto;}',
    '  body,body.sb-collapsed{padding:0 !important;background:#fff !important;}',
    '  .sidebar,.sb-toggle,.deck-bar,.deck-progress{display:none !important;}',
    '  .deck-stage{padding:0;}',
    '  .deck-stage>.slide,.js-rv .deck-stage>.slide{opacity:1;transform:none;border-radius:0;box-shadow:none;',
    '   max-width:1180px;margin:0 auto !important;page-break-after:always;}}',
    '</style>'
  ].join('\n');

  var SCROLLSPY = [
    '<script>',
    '(function(){',
    /* ---- leitura contínua: scrollspy, progresso e pílula de navegação ---- */
    'var $=function(id){return document.getElementById(id);};',
    'var stage=$("deck");',
    'var slides=[].slice.call(stage.children).filter(function(s){return s.classList.contains("slide");});',
    'var links=[].slice.call(document.querySelectorAll(".sb-nav a"));',
    'var sb=$("sidebar"),total=slides.length,cur=-1;',
    /* título de cada slide: o rótulo da sidebar; sem ele, o h2 do próprio slide */
    'var nomes={};links.forEach(function(a){var id=a.getAttribute("href").slice(1);if(!nomes[id])nomes[id]=a.textContent.trim();});',
    'function titulo(s,i){if(nomes[s.id])return nomes[s.id];var h=s.querySelector("h1,h2");',
    ' return h?h.textContent.trim().replace(/\\s+/g," "):"Slide "+(i+1);}',
    'function pad(n){return(n<10?"0":"")+n;}',
    /* slide atual: o último cujo topo já passou de 35% da altura da janela */
    'function atual(){var y=window.innerHeight*.35,k=0;',
    ' for(var i=0;i<total;i++){if(slides[i].getBoundingClientRect().top<=y)k=i;else break;}return k;}',
    'function upd(){',
    ' var h=document.documentElement,max=h.scrollHeight-window.innerHeight;',
    ' $("deckProgress").style.width=(max>0?Math.min(100,window.scrollY/max*100):100)+"%";',
    ' var k=atual();if(k===cur)return;cur=k;var s=slides[k];',
    ' $("deckCount").textContent=pad(k+1)+" / "+pad(total);',
    ' $("deckTitle").textContent=titulo(s,k);',
    ' $("deckPrev").disabled=k===0;$("deckNext").disabled=k===total-1;',
    ' links.forEach(function(a){a.classList.toggle("active",a.getAttribute("href")==="#"+s.id);});',
    ' var a=document.querySelector(".sb-nav a.active");',
    ' if(a){var n=a.parentNode,r=a.getBoundingClientRect(),nr=n.getBoundingClientRect();',
    '  if(r.top<nr.top||r.bottom>nr.bottom)a.scrollIntoView({block:"nearest"});}',
    '}',
    'var pend=false;window.addEventListener("scroll",function(){if(pend)return;pend=true;',
    ' requestAnimationFrame(function(){pend=false;upd();});},{passive:true});',
    'window.addEventListener("resize",upd);',
    'function vai(i){i=Math.max(0,Math.min(total-1,i));slides[i].scrollIntoView({behavior:"smooth",block:"start"});}',
    /* "anterior" no meio de um slide longo volta primeiro ao topo dele */
    'function anterior(){if(cur<0)return;var t=slides[cur].getBoundingClientRect().top;vai(t<-40?cur:cur-1);}',
    'function proximo(){vai(cur+1);}',
    '$("deckPrev").onclick=anterior;$("deckNext").onclick=proximo;',
    /* tela cheia */
    'function telaCheia(){var d=document;try{',
    ' if(d.fullscreenElement)d.exitFullscreen();else d.documentElement.requestFullscreen();}catch(e){}}',
    '$("deckFull").onclick=telaCheia;',
    'if(!document.fullscreenEnabled)$("deckFull").style.display="none";',
    /* entrada suave dos slides ao aparecerem; sem IntersectionObserver, ficam visíveis */
    'if("IntersectionObserver" in window&&!(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)){',
    ' document.documentElement.classList.add("js-rv");',
    ' var io=new IntersectionObserver(function(es){es.forEach(function(e){',
    '  if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target);}});},{threshold:.06});',
    ' slides.forEach(function(s){io.observe(s);});',
    ' window.addEventListener("beforeprint",function(){slides.forEach(function(s){s.classList.add("in");});});',
    '}',
    /* sidebar: botão de menu no mobile */
    'var bt=document.createElement("button");bt.className="sb-toggle";bt.innerHTML="&#9776;";',
    'bt.setAttribute("aria-label","Abrir menu");',
    'bt.onclick=function(){sb.classList.toggle("open");};document.body.appendChild(bt);',
    /* recolher/expandir a sidebar: a escolha fica guardada para a apresentação
       reabrir no mesmo estado. `localStorage` pode falhar com o HTML aberto de
       file:// em navegador restrito, então a leitura e a escrita são protegidas. */
    'var rec=$("sbCollapse"),borda=$("sbEdge");',
    'function guarda(v){try{localStorage.setItem("ccmSbRecolhida",v?"1":"0");}catch(e){}}',
    'function aplica(v){document.body.classList.toggle("sb-collapsed",v);',
    ' if(rec){rec.setAttribute("aria-expanded",v?"false":"true");',
    '  rec.title=(v?"Expandir":"Recolher")+" menu (tecla M)";',
    '  rec.setAttribute("aria-label",(v?"Expandir":"Recolher")+" menu");}',
    ' if(borda)borda.title=(v?"Expandir":"Recolher")+" menu (tecla M)";}',
    'function alternaSb(){var v=!document.body.classList.contains("sb-collapsed");aplica(v);guarda(v);}',
    'try{if(localStorage.getItem("ccmSbRecolhida")==="1")aplica(true);}catch(e){}',
    'if(rec)rec.addEventListener("click",alternaSb);',
    'if(borda)borda.addEventListener("click",alternaSb);',
    /* logo: volta à capa e fecha o menu no mobile */
    'var logo=$("sbLogo");',
    'if(logo)logo.addEventListener("click",function(e){e.preventDefault();',
    ' window.scrollTo({top:0,behavior:"smooth"});',
    ' if(window.innerWidth<=1100)sb.classList.remove("open");});',
    'links.forEach(function(a){',
    ' a.addEventListener("click",function(){if(window.innerWidth<=1100)sb.classList.remove("open");});});',
    /* teclado: ←/→ pulam de slide, M recolhe o menu, F tela cheia. Ignorado
       ao digitar num campo e com o diagrama de arquitetura ampliado. */
    'document.addEventListener("keydown",function(e){',
    ' if(e.ctrlKey||e.metaKey||e.altKey)return;',
    ' var t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;',
    ' if(document.querySelector(".arq-box.zoom"))return;',
    ' var k=e.key;',
    ' if(k==="ArrowRight"){e.preventDefault();proximo();}',
    ' else if(k==="ArrowLeft"){e.preventDefault();anterior();}',
    ' else if(k==="f"||k==="F"){e.preventDefault();telaCheia();}',
    ' else if((k==="m"||k==="M")&&window.innerWidth>1100){e.preventDefault();alternaSb();}',
    '});',
    'upd();',
     /* ampliar/reduzir o diagrama de arquitetura; no overlay, roda amplia e
       arraste desloca o SVG sem perder a nitidez do arquivo vetorial. */
    'function fecha(){document.querySelectorAll(".arq-box.zoom").forEach(function(x){',
     ' x.classList.remove("zoom");x._arqZoom=1;x._arqPanX=0;x._arqPanY=0;',
     ' var im=x.querySelector(".arq-img");if(im)im.style.transform="";',
     ' x.querySelector(".arq-zoom").innerHTML="\u2922 Ampliar";});}',
     'function pinta(box){',
     ' var im=box.querySelector(".arq-img");if(!im)return;',
     ' im.style.transform="translate("+box._arqPanX+"px,"+box._arqPanY+"px) scale("+box._arqZoom+")";',
     '}',
    'function alterna(box){',
    ' var bt=box.querySelector(".arq-zoom");',
    ' var on=box.classList.contains("zoom");',
    ' fecha();',
    ' if(!on){box.classList.add("zoom");box._arqZoom=1;box._arqPanX=0;box._arqPanY=0;',
    '  pinta(box);bt.innerHTML="✕ Fechar";}',
    '}',
    'document.querySelectorAll(".arq-box").forEach(function(box){',
    ' var bt=box.querySelector(".arq-zoom");',
    ' var img=box.querySelector(".arq-img");',
    ' box._arqZoom=1;box._arqPanX=0;box._arqPanY=0;',
    ' function ajustaAltura(){',
    '  if(!img||!img.naturalWidth||box.classList.contains("zoom"))return;',
    '  var slide=box.closest(".slide-arq");if(!slide)return;',
    '  var alturaImagem=box.clientWidth*img.naturalHeight/img.naturalWidth+16;',
    '  if(alturaImagem>box.clientHeight)slide.style.height=(slide.offsetHeight+alturaImagem-box.clientHeight)+"px";',
    ' }',
    ' img.addEventListener("load",ajustaAltura);ajustaAltura();',
    ' bt.addEventListener("click",function(e){e.stopPropagation();alterna(box);});',
    ' if(img){',
    '  img.addEventListener("wheel",function(e){',
    '   if(!box.classList.contains("zoom"))return;e.preventDefault();e.stopPropagation();',
    '   box._arqZoom=Math.max(.5,Math.min(8,box._arqZoom*(e.deltaY<0?1.15:.87)));pinta(box);',
    '  },{passive:false});',
    '  img.addEventListener("pointerdown",function(e){',
    '   if(!box.classList.contains("zoom"))return;e.preventDefault();img.setPointerCapture(e.pointerId);',
    '   img._arqDrag={x:e.clientX,y:e.clientY,px:box._arqPanX,py:box._arqPanY};img.classList.add("dragging");',
    '  });',
    '  img.addEventListener("pointermove",function(e){',
    '   var d=img._arqDrag;if(!d)return;box._arqPanX=d.px+e.clientX-d.x;box._arqPanY=d.py+e.clientY-d.y;pinta(box);',
    '  });',
    '  img.addEventListener("pointerup",function(e){img._arqDrag=null;img.classList.remove("dragging");',
    '   if(img.hasPointerCapture(e.pointerId))img.releasePointerCapture(e.pointerId);});',
    '  img.addEventListener("click",function(e){e.stopPropagation();',
    '   if(!box.classList.contains("zoom"))alterna(box);});',
    ' }',
    ' box.addEventListener("click",function(){if(box.classList.contains("zoom"))fecha();});',
    '});',
    'document.addEventListener("keydown",function(e){',
    ' var box=document.querySelector(".arq-box.zoom");if(!box)return;',
    ' if(e.key==="+"){box._arqZoom=Math.min(8,box._arqZoom*1.2);pinta(box);}',
    ' if(e.key==="-"){box._arqZoom=Math.max(.5,box._arqZoom*.83);pinta(box);}',
    '});',
    'document.addEventListener("keydown",function(e){if(e.key==="Escape")fecha();});',
    '})();',
    '<\/script>'
  ].join('\n');

  /* DevOps: o slide é institucional, mas o quadro "Neste dimensionamento" sai
     do sizing — componentes, serviço OCI, o que foi dimensionado e as horas de
     cada um. Com mais de um cenário, cada um ganha a sua tabela. */
  function secDevops(sec, cenarios) {
    var com = cenarios.filter(function (c) { return c.devops; });
    var multi = cenarios.length > 1;
    var tabelas = com.map(function (c) {
      var d = c.devops;
      var lin = d.itens.map(function (i) {
        return '<tr><td class="vmname">' + esc(i.nome) + '</td><td>' + esc(i.servico) + '</td>' +
          '<td>' + (i.detalhe ? esc(i.detalhe) : '—') + '</td>' +
          '<td class="num">' + (i.horas ? nf(i.horas) + 'h' : '—') + '</td></tr>';
      }).join('');
      return (multi ? '<div class="dv-cen">' + esc(c.nome) + '</div>' : '') +
        '<table style="margin-top:12px;"><thead><tr><th>Componente</th><th>Serviço</th>' +
        '<th>Dimensionado</th><th class="num">Horas</th></tr></thead><tbody>' + lin +
        '<tr class="dv-tot"><td colspan="3">Total de horas de implantação da esteira</td>' +
        '<td class="num">' + nf(d.horas) + 'h</td></tr></tbody></table>';
    });
    return sec.replace('__DEVOPS_RESUMO__', tabelas.length ? tabelas.join('')
      : '<div class="note">O dimensionamento atual não traz a esteira DevOps — o slide apresenta a arquitetura de referência.</div>');
  }

  /* MySQL HeatWave: os três cards (DB System, HeatWave Cluster, Lakehouse)
     ganham o selo "Contratado" conforme o sizing, e o quadro "Neste
     dimensionamento" traz o que cada cenário contratou. */
  function secMysql(sec, cenarios) {
    var com = cenarios.filter(function (c) { return c.mysql; });
    var algum = function (k) { return com.some(function (c) { return c.mysql[k]; }); };
    var selo = '<span class="my-on">Contratado</span>';
    [['DB', com.length > 0], ['HW', algum('heatwave')], ['LH', algum('lakehouse')]].forEach(function (x) {
      sec = sec.replace('__MYC_' + x[0] + '__', x[1] ? ' on' : '')
               .replace('__MY_' + x[0] + '__', x[1] ? selo : '');
    });
    var multi = cenarios.length > 1;
    var gb = function (v) { return nf(v) + ' GB'; };
    var tabelas = com.map(function (c) {
      var m = c.mysql, lin = [];
      var row = function (a, b) { lin.push('<tr><td class="vmname">' + esc(a) + '</td><td>' + b + '</td></tr>'); };
      row('DB System', esc(nf(m.instancias) + (m.instancias === 1 ? ' instância · ' : ' instâncias · ') + m.shape +
          (m.instancias > 1 ? ' cada' : '')));
      row('Alta disponibilidade', m.ha ? 'Sim — primária e duas secundárias em fault domains distintos' : 'Não — instância única');
      if (m.storage) {
        row('Storage de dados', esc(gb(m.storage) + (m.instancias > 1 ? ' (' + gb(m.storagePorInst) + ' por instância)' : '')));
      }
      row('Expansão automática de storage', m.expansao
        ? 'Habilitada' + (m.expansaoMax ? ' · limite de ' + esc(gb(m.expansaoMax)) : '') : 'Não');
      if (m.backup || m.retencao) {
        row('Backup', esc([m.backup ? gb(m.backup) : '', m.retencao ? 'retenção de ' + m.retencao : '']
          .filter(Boolean).join(' · ')));
      }
      row('Cópia do backup em outra região', m.crossRegion ? 'Sim' : 'Não');
      row('HeatWave Cluster', m.heatwave
        ? esc(nf(m.heatwaveNodes) + (m.heatwaveNodes === 1 ? ' node' : ' nodes') +
              (m.heatwaveShape ? ' ' + m.heatwaveShape : '') + (m.heatwaveGB ? ' · ' + gb(m.heatwaveGB) + ' de storage' : ''))
        : 'Não');
      row('Lakehouse', m.lakehouse ? 'Habilitado' + (m.lakehouseGB ? ' · ' + esc(gb(m.lakehouseGB)) : '') : 'Não');
      if (m.object) row('Object Storage', esc(gb(m.object)));
      if (m.horasDeploy) row('Horas de implantação', nf(m.horasDeploy) + 'h');
      if (m.horasDBA) row('Horas de DBA', nf(m.horasDBA) + 'h');
      return (multi ? '<div class="my-cen">' + esc(c.nome) + '</div>' : '') +
        '<table style="margin-top:12px;"><thead><tr><th>Recurso</th><th>Dimensionado</th></tr></thead><tbody>' +
        lin.join('') +
        (m.horas ? '<tr class="my-tot"><td>Total de horas do MySQL</td><td>' + nf(m.horas) + 'h</td></tr>' : '') +
        '</tbody></table>';
    });
    return sec.replace('__MYSQL_RESUMO__', tabelas.length ? tabelas.join('')
      : '<div class="note">O dimensionamento atual não traz MySQL — o slide apresenta a arquitetura de referência.</div>');
  }

  /* PostgreSQL: mesmo molde do MySQL — selos nos três cards (DB System,
     réplicas/HA, backup em outra região) e o quadro "Neste dimensionamento". */
  function secPostgres(sec, cenarios) {
    var com = cenarios.filter(function (c) { return c.postgres; });
    var algum = function (k) { return com.some(function (c) { return c.postgres[k]; }); };
    var selo = '<span class="pg-on">Contratado</span>';
    [['DB', com.length > 0], ['HA', algum('ha')], ['BK', algum('crossRegion')]].forEach(function (x) {
      sec = sec.replace('__PGC_' + x[0] + '__', x[1] ? ' on' : '')
               .replace('__PG_' + x[0] + '__', x[1] ? selo : '');
    });
    var multi = cenarios.length > 1;
    var gb = function (v) { return nf(v) + ' GB'; };
    var tabelas = com.map(function (c) {
      var p = c.postgres, lin = [];
      var row = function (a, b) { lin.push('<tr><td class="vmname">' + esc(a) + '</td><td>' + b + '</td></tr>'); };
      row('DB System', esc(nf(p.nodes) + (p.nodes === 1 ? ' nó · ' : ' nós · ') + p.shape +
        (p.ocpuNode ? ' · ' + nf(p.ocpuNode) + ' OCPU' : '') + (p.ramNode ? ' · ' + gb(p.ramNode) + ' RAM' : '') +
        (p.nodes > 1 ? ' cada' : '')));
      row('Alta disponibilidade', p.ha
        ? 'Sim — primário e ' + (p.nodes - 1) + (p.nodes - 1 === 1 ? ' réplica' : ' réplicas') +
          ' em fault domains distintos, com failover automático'
        : 'Não — nó único');
      if (p.storage) row('Database Optimized Storage', esc(gb(p.storage) + ' iniciais'));
      if (p.tier) row('Performance tier', esc(p.tier));
      if (p.retencao) row('Backup automático', 'Retenção de ' + esc(p.retencao));
      row('Cópia do backup em outra região', p.crossRegion ? 'Sim' : 'Não');
      if (p.object) row('Object Storage', esc(gb(p.object)));
      if (p.horasDeploy) row('Horas de implantação', nf(p.horasDeploy) + 'h');
      if (p.horasDBA) row('Horas de DBA', nf(p.horasDBA) + 'h');
      return (multi ? '<div class="pg-cen">' + esc(c.nome) + '</div>' : '') +
        '<table style="margin-top:12px;"><thead><tr><th>Recurso</th><th>Dimensionado</th></tr></thead><tbody>' +
        lin.join('') +
        (p.horas ? '<tr class="pg-tot"><td>Total de horas do PostgreSQL</td><td>' + nf(p.horas) + 'h</td></tr>' : '') +
        '</tbody></table>';
    });
    return sec.replace('__POSTGRES_RESUMO__', tabelas.length ? tabelas.join('')
      : '<div class="note">O dimensionamento atual não traz PostgreSQL — o slide apresenta a arquitetura de referência.</div>');
  }

  /* Migração Oracle IaaS → PaaS: o quadro "Neste dimensionamento" mostra o
     DB System de destino de cada banco Oracle PaaS. A fonte é a mesma do
     restante do deck: o host OraclePAAS da lista `data` (OCPU e RAM vêm do
     pacote DbaaS, já convertidos pelo parser). Sem host detalhado, vale o
     bloco `oracle_paas_data` — desde que o banco esteja contratado (OCPU ou
     RAM > 0), porque versão e edição vêm preenchidas por padrão.
     O passo "Ajuste para produção" recebe o alvo (__MIG_PROD__): com um único
     banco, os números dele; com vários, a referência ao quadro. */
  function bancosOracleMig(c) {
    var hs = c.hosts.filter(function (h) { return h.tipo === 'OraclePAAS'; });
    if (hs.length) {
      return hs.map(function (h) {
        return { nome: h.nome, versao: h.dbVersao, edicao: h.edicaoDB, shape: h.shape,
                 ocpu: h.ocpu, ram: h.ram, dados: h.dataStorage, reco: h.recoveryStorage,
                 boot: h.boot, retencao: h.retencao, horasDeploy: h.horasDeploy, horasDBA: h.horasDBA };
      });
    }
    var pd = (c.bruto || {}).oracle_paas_data || {};
    if (!(Number(pd.ocpu) > 0 || Number(pd.ram) > 0 || Number(pd.ecpu) > 0)) return [];
    var ecpu = /ecpu/i.test(String(pd.type_cpu || ''));
    return [{ nome: pd.db_name || 'Banco Oracle', versao: pd.db_version,
              edicao: String(pd.db_licence || '').replace(/\s*Edition$/i, ''),
              shape: ecpu ? pd.shape_ecpu : pd.shape,
              ocpu: Number(ecpu ? pd.ecpu : pd.ocpu) || 0, unidade: ecpu ? 'ECPU' : 'OCPU',
              ram: Number(pd.ram) || 0, dados: Number(pd.block_volume) || 0,
              reco: Number(pd.block_volume_fra) || 0, boot: Number(pd.boot_volume) || 0,
              retencao: String(pd.bkp_retencao || ''), horasDeploy: 0, horasDBA: Number(pd.horas_dba) || 0 }];
  }

  function secMigPaas(sec, cenarios) {
    var multi = cenarios.length > 1;
    var gb = function (v) { return v ? nf(v) + ' GB' : '—'; };
    var cpu = function (b) { return nf(b.ocpu) + ' ' + (b.unidade || 'OCPU'); };
    var todos = [];
    var tabelas = cenarios.map(function (c) {
      var bs = bancosOracleMig(c);
      if (!bs.length) return '';
      todos = todos.concat(bs);
      var lin = bs.map(function (b) {
        var ver = [b.versao, b.edicao ? b.edicao + ' Edition' : ''].filter(Boolean).join(' · ');
        return '<tr><td class="vmname">' + esc(b.nome) + '</td><td>' + esc(ver || '—') + '</td>' +
          '<td>' + esc(b.shape || '—') + '</td><td class="num">' + esc(cpu(b)) + '</td>' +
          '<td class="num">' + gb(b.ram) + '</td><td class="num">' + gb(b.dados) + '</td>' +
          '<td class="num">' + gb(b.reco) + '</td><td>' + esc(b.retencao || '—') + '</td></tr>';
      }).join('');
      var hDep = bs.reduce(function (a, b) { return a + (b.horasDeploy || 0); }, 0);
      var hDba = bs.reduce(function (a, b) { return a + (b.horasDBA || 0); }, 0);
      var hrs = [hDep ? nf(hDep) + 'h de implantação' : '', hDba ? nf(hDba) + 'h de DBA' : '']
        .filter(Boolean).join(' · ');
      return (multi ? '<div class="mp-cen">' + esc(c.nome) + '</div>' : '') +
        '<table style="margin-top:12px;"><thead><tr><th>Banco</th><th>Versão · edição</th><th>Shape</th>' +
        '<th class="num">CPU</th><th class="num">RAM</th><th class="num">Dados</th>' +
        '<th class="num">Recovery area</th><th>Retenção do backup</th></tr></thead><tbody>' + lin +
        '</tbody></table>' +
        (hrs ? '<div class="mp-hrs">Horas previstas no dimensionamento: <strong>' + hrs + '</strong>.</div>' : '');
    }).filter(Boolean);

    var alvo = 'os recursos da produção atual';
    if (todos.length === 1 && todos[0].ocpu) {
      var b = todos[0];
      alvo = '<strong>' + esc(cpu(b) + (b.ram ? ' e ' + nf(b.ram) + ' GB de RAM' : '')) + '</strong>, como dimensionado';
    } else if (todos.length > 1) {
      alvo = 'os recursos dimensionados para cada banco, no quadro abaixo';
    }
    return sec.replace('__MIG_PROD__', alvo)
      .replace('__MIG_RESUMO__', tabelas.length ? tabelas.join('')
        : '<div class="note">O dimensionamento atual não traz banco Oracle PaaS — os recursos de produção serão definidos no levantamento do ambiente de origem.</div>');
  }

  /* Autonomous Recovery Service: o backup gerenciado de cada banco Oracle
     PaaS. A fonte é o host OraclePAAS da lista `data` (h.ars, lido pelo
     parser a partir da chave de cobrança). Sem host detalhado, vale o bloco
     `oracle_paas_data` — banco contratado (OCPU/RAM > 0) e consumo de backup
     calculado (total_backup_with_margin_gb > 0), já que recovery_service_tier
     vem preenchido por padrão. */
  function bancosARS(c) {
    var hs = c.hosts.filter(function (h) { return h.tipo === 'OraclePAAS' && h.ars; });
    if (hs.length) return hs.map(function (h) { return { nome: h.nome, a: h.ars }; });
    var pd = (c.bruto || {}).oracle_paas_data || {};
    var n = function (k) { return Number(pd[k]) || 0; };
    if (!(n('ocpu') > 0 || n('ram') > 0 || n('ecpu') > 0) || !(n('total_backup_with_margin_gb') > 0)) return [];
    var comp = n('total_backup_compressed_gb'), mar = n('safety_margin_5pct_gb');
    return [{ nome: pd.db_name || 'Banco Oracle', a: {
      zdl: /zero\s*data\s*loss/i.test(String(pd.recovery_service_tier || '')),
      gb: n('total_backup_with_margin_gb'), retencao: String(pd.retention_period || ''),
      full: n('full_backup_gb'), inc: n('incremental_gb'), redo: n('redo_log_gb'),
      ratio: n('backup_compression_ratio'),
      totFull: n('total_backup_full_gb'), xFull: n('full_backup_gb') ? Math.round(n('total_backup_full_gb') / n('full_backup_gb')) : 0,
      totInc: n('total_backup_incremental_gb'), xInc: n('incremental_gb') ? Math.round(n('total_backup_incremental_gb') / n('incremental_gb')) : 0,
      totRedo: n('total_backup_redo_gb'), xRedo: n('redo_log_gb') ? Math.round(n('total_backup_redo_gb') / n('redo_log_gb')) : 0,
      comprimido: comp, margem: mar, margemPct: comp ? Math.round(mar / comp * 100) : 0 } }];
  }

  function temARS(cenarios) {
    return cenarios.some(function (c) { return bancosARS(c).length > 0; });
  }

  function secARS(sec, cenarios, cfg) {
    var amb = 'No ambiente ' + esc((cfg || {}).cliente || 'do cliente') + ', o banco foi dimensionado com o ';
    var multi = cenarios.length > 1;
    var gb = function (v) { return nf(v) + ' GB'; };
    var NOME = { zdl: 'Zero Data Loss Autonomous Recovery Service', std: 'Autonomous Recovery Service' };
    var temZdl = false, temStd = false, todos = [];
    var blocos = cenarios.map(function (c) {
      var bs = bancosARS(c);
      if (!bs.length) return '';
      todos = todos.concat(bs);
      return (multi ? '<div class="ars-cen">' + esc(c.nome) + '</div>' : '') + bs.map(function (b) {
        var a = b.a;
        if (a.zdl) temZdl = true; else temStd = true;
        /* memória de cálculo do consumo: cada parcela só aparece se o sizing a trouxer */
        var passo = function (rot, det, val, cls) {
          return '<div class="ars-calc-i' + (cls ? ' ' + cls : '') + '"><span class="r">' + rot + '</span>' +
            '<span class="v">' + val + '</span>' + (det ? '<span class="d">' + det + '</span>' : '') + '</div>';
        };
        var vez = function (base, x) { return base && x ? gb(base) + ' × ' + nf(x) : ''; };
        var calc = [];
        if (a.totFull) calc.push(passo('Backups full', vez(a.full, a.xFull), gb(a.totFull)));
        if (a.totInc) calc.push(passo('Incrementais diários', vez(a.inc, a.xInc), gb(a.totInc)));
        if (a.totRedo) calc.push(passo('Redo log diário', vez(a.redo, a.xRedo), gb(a.totRedo)));
        if (a.comprimido) calc.push(passo('Após compressão', a.ratio ? 'taxa ' + nf(a.ratio) + ':1' : '', gb(a.comprimido)));
        if (a.margem) calc.push(passo('Margem de segurança', a.margemPct ? nf(a.margemPct) + '%' : '', '+ ' + gb(a.margem)));
        calc.push(passo('Contratado', 'GB/mês', gb(a.gb), 'tot'));
        return '<div class="ars-db"><div class="ars-db-h"><span class="nm">' + esc(b.nome) + '</span>' +
          '<span class="ars-tier ' + (a.zdl ? 'zdl' : 'std') + '">' + NOME[a.zdl ? 'zdl' : 'std'] + '</span>' +
          (a.retencao ? '<span class="ret">Retenção de ' + esc(a.retencao.toLowerCase()) + '</span>' : '') +
          '</div><div class="ars-calc">' + calc.join('') + '</div></div>';
      }).join('');
    }).filter(Boolean);

    var on = function (x) { return x ? ' on' : ''; };
    var tag = '<span class="ars-tag">Neste dimensionamento</span>';
    var cli;
    if (temZdl && temStd) {
      cli = 'Neste dimensionamento há bancos nos <strong>dois níveis</strong> — o quadro abaixo mostra o de cada um.';
    } else if (temZdl) {
      cli = amb + '<strong>Zero Data Loss Autonomous Recovery Service</strong>: além dos backups, o redo segue para o serviço em tempo real, e a perda potencial fica abaixo de 1 segundo.';
    } else if (temStd) {
      cli = amb + '<strong>Autonomous Recovery Service</strong>: backups incrementais e de archive log gerenciados pela Oracle. A proteção do redo em tempo real (Zero Data Loss) é a evolução disponível.';
    } else {
      cli = 'O dimensionamento atual não traz Recovery Service contratado — o slide apresenta os dois níveis do serviço.';
    }
    return sec.replace(/__ARS_STD_ON__/g, on(temStd)).replace(/__ARS_ZDL_ON__/g, on(temZdl))
      .replace(/__ARS_FOCO__/g, (temStd !== temZdl) ? ' foco' : '')
      .replace(/__ARS_STD_TAG__/g, temStd ? tag : '').replace(/__ARS_ZDL_TAG__/g, temZdl ? tag : '')
      .replace('__ARS_CLIENTE__', cli)
      .replace('__ARS_RESUMO__', blocos.length ? blocos.join('')
        : '<div class="note">O dimensionamento atual não traz consumo de Recovery Service para o banco Oracle.</div>');
  }

  /* Bare Metal: o quadro "Neste dimensionamento" lista cada servidor com
     shape, OCPU (núcleos físicos), RAM, sistema operacional, disco e as
     licenças que o sizing já contabiliza. */
  function secBareMetal(sec, cenarios) {
    var multi = cenarios.length > 1;
    var tabelas = cenarios.map(function (c) {
      var hs = c.hosts.filter(function (h) { return h.bareMetal; });
      if (!hs.length) return '';
      var lin = hs.map(function (h) {
        var lic = [];
        if (h.spla) lic.push(nf(h.spla) + ' SPLA');
        if (h.sqlPacks) lic.push('SQL ' + (h.sqlEdicao || 'Standard') + ' ' + nf(h.sqlCores) + ' cores');
        if (h.av) lic.push(nf(h.av) + ' antivírus');
        var disco = [h.boot ? nf(h.boot) + ' GB boot' : '', h.block ? nf(h.block) + ' GB block' : '']
          .filter(Boolean).join(' + ');
        return '<tr><td class="vmname">' + esc(h.nome) + '</td><td>' + esc(h.shape) + '</td>' +
          '<td class="num">' + nf(h.ocpu) + '</td><td class="num">' + nf(h.ram) + ' GB</td>' +
          '<td>' + esc(h.so || '—') + '</td><td>' + (disco ? esc(disco) : '—') + '</td>' +
          '<td>' + (lic.length ? esc(lic.join(' · ')) : '—') + '</td></tr>';
      }).join('');
      return (multi ? '<div class="bm-cen">' + esc(c.nome) + '</div>' : '') +
        '<table style="margin-top:12px;"><thead><tr><th>Servidor</th><th>Shape</th><th class="num">OCPU</th>' +
        '<th class="num">RAM</th><th>S.O.</th><th>Disco</th><th>Licenças no sizing</th></tr></thead><tbody>' +
        lin + '</tbody></table>';
    }).filter(Boolean);
    return sec.replace('__BM_RESUMO__', tabelas.length ? tabelas.join('')
      : '<div class="note">O dimensionamento atual não traz servidor Bare Metal — o slide apresenta o conceito.</div>');
  }

  /* ---------- montagem final ---------- */
  function build(tpl, cenarios, cfg) {
    cfg = cfg || {};
    cfg.cliente = cfg.cliente || 'Cliente';
    cfg.clienteUp = cfg.cliente.toUpperCase();
    cfg.data = cfg.data || new Date().toLocaleDateString('pt-BR');
    cenarios = cenarios || [];
    /* A seção do ambiente (divisor, comparativo, cenários e implantação) só
       existe se ao menos um slide dela for gerado. Sem JSON importado, ou com
       todas as caixas da seção 02 desmarcadas — caso de um deck só de
       migração de banco, em que o JSON serve apenas para ler o banco —, a
       apresentação fica só com a seção 01 e os blocos de banco. */
    var ambSlides = cenarios.length > 0 && (
      (cfg.incluirComparativo !== false && cenarios.length > 1) ||
      (cfg.incluirArquitetura !== false && cenarios.some(function (c) { return c.arquitetura; })) ||
      (cfg.incluirFluxo !== false && cenarios.some(function (c) {
        return c.hosts.length || c.mysql || c.postgres;
      })) ||
      cfg.incluirVisao !== false || cfg.incluirInventario !== false ||
      cfg.incluirDetalhe !== false || cfg.incluirImplantacao !== false);
    var temAmb = !!ambSlides;
    cfg.subtitulo = cfg.subtitulo || (temAmb
      ? ('Dimensionamento de infraestrutura e modelos de acesso — ' +
         (cenarios.length > 1 ? cenarios.length + ' cenários avaliados' : 'cenário avaliado') +
         ' para a migração do ambiente à Oracle Cloud Infrastructure.')
      : 'Oracle Cloud Infrastructure — plataforma, serviços e modelos de adoção para o ambiente ' +
        cfg.cliente + '.');
    cfg.ambLead = cfg.ambLead ||
      ((cenarios.length > 1
        ? 'O comparativo entre as opções abre a seção; em seguida cada cenário é apresentado com sua visão geral, os hosts agrupados por função e o detalhamento de recursos por máquina.'
        : 'O cenário é apresentado com sua visão geral, os hosts agrupados por função e o detalhamento de recursos por máquina.'));

    /* lista efetiva de seções da OCI; vazia = a seção 01 inteira some e o
       ambiente passa a ser a seção principal */
    /* As seções de banco — Oracle e SQL Server — não entram no bloco da OCI:
       cada família ganha o seu próprio grupo na navegação, logo abaixo. */
    var SEC_FORA_OCI = ['s_dblic', 's_dbhost', 's_dr_pdb', 's_dr_dg', 's_ars', 's_mig_paas',
                        's_sqllic', 's_sqlao', 's_sqlls', 's_mysql', 's_postgres', 's_fortilic',
                        's_baremetal'];
    /* FSDR e Cross Region Replication seguem o dimensionamento quando a lista
       de seções não é informada (uso programático): sem réplica em nenhum
       cenário, explicá-las seria falar de algo fora do escopo. */
    var temConect = function (k) {
      return cenarios.some(function (c) { return (c.conectividade || {})[k]; });
    };
    var SEC_COND = { s_fsdr: temConect('fsdr'), s_crr: temConect('crr') || temConect('fsdr'),
                     s_burst: temConect('burstable'),
                     s_devops: cenarios.some(function (c) { return c.devops; }) };
    var idsOCI = (cfg.secoesOCI || tpl.order.filter(function (id) {
      return !(id in SEC_COND) || SEC_COND[id];
    })).filter(function (id) {
      return !!tpl.sections[id] && SEC_FORA_OCI.indexOf(id) === -1;
    });
    var temOCI = idsOCI.length > 0;
    var numAmb = temOCI ? '02' : '01';

    var vars = function (s) {
      return s.replace(/__NUM_AMB__/g, numAmb)
              .replace(/__CLIENTE_UP__/g, esc(cfg.clienteUp))
              .replace(/__CLIENTE__/g, esc(cfg.cliente))
              .replace(/__DATA__/g, esc(cfg.data))
              .replace(/__SUBTITULO__/g, esc(cfg.subtitulo))
              .replace(/__AMB_LEAD__/g, esc(cfg.ambLead))
              .replace(/__LOGO__/g, tpl.logo);
    };

    /* títulos curtos para a sidebar das seções fixas */
    var FIXAS = {
      s_cloud_arch:  ['Cloud Architecture', 'Cloud Architecture'],
      s_oci:         ['O que é a Oracle Cloud Infrastructure', 'O que é a OCI'],
      s_regioes:     ['Regiões OCI no Brasil', 'Regiões no Brasil'],
      s_plataformas: ['Plataformas suportadas', 'Plataformas'],
      s_multicloud:  ['Multi Cloud', 'Multi Cloud'],
      s_burst:       ['Instâncias burstable — base de 12,5% ou 50%', 'Burstable'],
      s_fault:       ['Fault Domains & Regiões — arquitetura', 'Fault Domains'],
      s_fault_dur:   ['Storage replicado automaticamente', 'Storage replicado'],
      s_fsdr:        ['Full Stack Disaster Recovery — orquestração de DR', 'Full Stack DR'],
      s_crr:         ['Cross Region Replication — discos na região de DR', 'Cross Region Replication'],
      s_cloudadvisor:['Cloud Advisor', 'Cloud Advisor'],
      s_compliance:  ['Compliance na Oracle Cloud', 'Compliance'],
      s_cloudguard:  ['Cloud Guard', 'Cloud Guard'],
      s_ai:          ['OCI — A infraestrutura escolhida para IA', 'Infraestrutura para IA'],
      s_gpu:         ['GPU na OCI — shapes NVIDIA A10', 'GPU · shapes A10'],
      s_oke:         ['OKE — Kubernetes gerenciado na OCI', 'OKE · conceitos'],
      s_oke_tipos:   ['OKE — tipo de cluster e modo de escala', 'OKE · cluster e escala'],
      s_devops:      ['DevOps — do código ao cluster OKE', 'DevOps · esteira'],
      s_mysql:       ['MySQL HeatWave — banco gerenciado e analytics', 'MySQL HeatWave'],
      s_postgres:    ['PostgreSQL gerenciado na OCI', 'PostgreSQL'],
      s_baremetal:   ['Bare Metal — o servidor físico inteiro, dedicado', 'Bare Metal'],
      s_ccm_exp:    ['CCM — Expertise em OCI', 'Expertise CCM'],
      s_dblic:       ['Oracle Database — licenciamento', 'Licenciamento Oracle'],
      s_dbhost:      ['Hospedagem em provedor de terceiros', 'Provedores terceiros'],
      s_dr_pdb:      ['Refreshable PDB — contingência na Standard Edition', 'DR · Refreshable PDB'],
      s_dr_dg:       ['Data Guard — replicação contínua na Enterprise Edition', 'DR · Data Guard'],
      s_ars:         ['Autonomous Recovery Service — backup gerenciado do Oracle', 'Recovery Service'],
      s_mig_paas:    ['Migração do banco Oracle — IaaS para PaaS', 'Migração IaaS → PaaS'],
      s_sqllic:      ['SQL Server — licenciamento SPLA', 'Licenciamento SQL'],
      s_sqlao:       ['SQL Server Always On — replicação síncrona com failover', 'SQL · Always On'],
      s_sqlls:       ['Log Shipping — replicação por envio de log', 'SQL · Log Shipping'],
      s_fortilic:    ['FortiGate — bundles de licença FortiGuard', 'Licenciamento FortiGate']
    };

    var nav = [], corpo = [];
    /* rótulos dos blocos de navegação; a numeração acompanha a existência
       (ou não) da seção institucional */
    var grupoOCI = '01 · Oracle Cloud Infrastructure';
    var grupoAmb = (temOCI ? '02' : '01') + ' · Ambiente ' + cfg.cliente;

    /* --- Seção 01: OCI (fixa; omitida quando nenhuma seção é marcada) --- */
    if (temOCI) {
      corpo.push(vars(tpl.sections.s_sec_cloud));
      idsOCI.forEach(function (id) {
        corpo.push(id === 's_devops' ? secDevops(vars(tpl.sections[id]), cenarios)
                                     : vars(tpl.sections[id]));
        nav.push({ id: id, titulo: FIXAS[id][0], curto: FIXAS[id][1], grupo: grupoOCI });
      });
    }

    /* mesma regra do gerenciador: o banco pode vir como host PaaS na lista
       `data` ou apenas dimensionado em `oracle_paas_data` (onde versão e
       edição vêm preenchidas por padrão — quem confirma é OCPU/RAM > 0) */
    var temOraclePaaS = cenarios.some(function (cen) {
      if (cen.hosts.some(function (h) { return h.tipo === 'OraclePAAS'; })) return true;
      var pd = (cen.bruto || {}).oracle_paas_data || {};
      return Number(pd.ocpu) > 0 || Number(pd.ram) > 0;
    });
    /* Quais slides de banco entram: a escolha do usuário manda. Quando
       `secoesOCI` não é informado (uso programático), o dimensionamento decide —
       mas os dois slides de DR são um opcional comercial, não uma consequência
       de haver banco Oracle: ficam de fora até serem pedidos explicitamente. */
    var SEC_BANCO = ['s_dblic', 's_dbhost', 's_dr_pdb', 's_dr_dg'];
    var SEC_DR = ['s_dr_pdb', 's_dr_dg'];
    var idsBanco = cfg.secoesOCI
      ? SEC_BANCO.filter(function (id) {
          return cfg.secoesOCI.indexOf(id) !== -1 && tpl.sections[id];
        })
      : (temOraclePaaS ? SEC_BANCO.filter(function (id) {
          return !!tpl.sections[id] &&
                 (SEC_DR.indexOf(id) === -1 || cfg.incluirDR === true);
        }) : []);
    if (cfg.incluirDR === false) {
      idsBanco = idsBanco.filter(function (id) { return id !== 's_dr_pdb' && id !== 's_dr_dg'; });
    }
    if (idsBanco.length) {
      /* o banco é assunto próprio: ganha o seu bloco na navegação, tanto no
         sumário quanto na barra lateral */
      var grupoBanco = 'Oracle Database';
      idsBanco.forEach(function (id) {
        corpo.push(vars(tpl.sections[id]));
        nav.push({ id: id, titulo: FIXAS[id][0], curto: FIXAS[id][1], grupo: grupoBanco });
      });
    }

    /* Autonomous Recovery Service: entra quando o banco Oracle PaaS traz o
       backup no Recovery Service (padrão ou Zero Data Loss) — ou quando o
       usuário o marca no passo 3. Mesmo bloco de navegação do Oracle. */
    var querARS = cfg.secoesOCI ? cfg.secoesOCI.indexOf('s_ars') !== -1 : temARS(cenarios);
    if (querARS && tpl.sections.s_ars) {
      corpo.push(secARS(vars(tpl.sections.s_ars), cenarios, cfg));
      nav.push({ id: 's_ars', titulo: FIXAS.s_ars[0], curto: FIXAS.s_ars[1], grupo: 'Oracle Database' });
    }

    /* Migração IaaS → PaaS: só entra quando pedida explicitamente no passo 3.
       Ter banco Oracle no sizing não basta — é um serviço de migração, não uma
       consequência do dimensionamento — então no uso programático (sem
       `secoesOCI`) fica de fora. Mesmo bloco de navegação do Oracle. */
    if (cfg.secoesOCI && cfg.secoesOCI.indexOf('s_mig_paas') !== -1 && tpl.sections.s_mig_paas) {
      corpo.push(secMigPaas(vars(tpl.sections.s_mig_paas), cenarios));
      nav.push({ id: 's_mig_paas', titulo: FIXAS.s_mig_paas[0], curto: FIXAS.s_mig_paas[1],
                 grupo: 'Oracle Database' });
    }

    /* SQL Server segue a mesma regra do Oracle, com a diferença de que aqui o
       banco é sempre IaaS: o host vem como BDSQL na lista `data`, ou apenas
       dimensionado em `bd_sql_data` — onde versão e edição vêm preenchidas por
       padrão, e quem confirma a contratação é OCPU/RAM > 0. */
    var temSQLServer = cenarios.some(function (cen) {
      if (cen.hosts.some(function (h) { return h.tipo === 'BDSQL'; })) return true;
      var sd = (cen.bruto || {}).bd_sql_data || {};
      return Number(sd.ocpu) > 0 || Number(sd.ram) > 0;
    });
    var SEC_SQL = ['s_sqllic', 's_sqlao', 's_sqlls'];
    /* Always On e Log Shipping são soluções de contingência — opcional
       comercial, como o DR do Oracle. Havendo SQL no dimensionamento, o
       licenciamento entra sozinho; os dois slides de HA só entram quando o
       sizing marca o recurso no host, ou quando o usuário os pede. */
    var temAlwaysOn = cenarios.some(function (cen) {
      if (cen.hosts.some(function (h) { return h.alwaysOn; })) return true;
      return /^(sim|yes|true|1)$/i.test(String(((cen.bruto || {}).bd_sql_data || {}).always_on || ''));
    });
    var temLogShipping = cenarios.some(function (cen) {
      if (cen.hosts.some(function (h) { return h.logShipping; })) return true;
      return /^(sim|yes|true|1)$/i.test(String(((cen.bruto || {}).bd_sql_data || {}).log_shipping || ''));
    });
    var SQL_AUTO = { s_sqllic: true, s_sqlao: temAlwaysOn, s_sqlls: temLogShipping };
    var idsSQL = cfg.secoesOCI
      ? SEC_SQL.filter(function (id) {
          return cfg.secoesOCI.indexOf(id) !== -1 && tpl.sections[id];
        })
      : (temSQLServer ? SEC_SQL.filter(function (id) {
          return !!tpl.sections[id] && SQL_AUTO[id];
        }) : []);
    if (idsSQL.length) {
      var grupoSQL = 'SQL Server';
      idsSQL.forEach(function (id) {
        corpo.push(vars(tpl.sections[id]));
        nav.push({ id: id, titulo: FIXAS[id][0], curto: FIXAS[id][1], grupo: grupoSQL });
      });
    }

    /* MySQL HeatWave: PaaS, lido da linha SERVICOS do DB System. Ganha bloco
       próprio na navegação, como as outras famílias de banco. */
    var querMy = cfg.secoesOCI ? cfg.secoesOCI.indexOf('s_mysql') !== -1
                               : cenarios.some(function (c) { return c.mysql; });
    if (querMy && tpl.sections.s_mysql) {
      corpo.push(secMysql(vars(tpl.sections.s_mysql), cenarios));
      nav.push({ id: 's_mysql', titulo: FIXAS.s_mysql[0], curto: FIXAS.s_mysql[1], grupo: 'MySQL HeatWave' });
    }
    /* PostgreSQL: mesma regra do MySQL, com bloco próprio na navegação */
    var querPg = cfg.secoesOCI ? cfg.secoesOCI.indexOf('s_postgres') !== -1
                               : cenarios.some(function (c) { return c.postgres; });
    if (querPg && tpl.sections.s_postgres) {
      corpo.push(secPostgres(vars(tpl.sections.s_postgres), cenarios));
      nav.push({ id: 's_postgres', titulo: FIXAS.s_postgres[0], curto: FIXAS.s_postgres[1], grupo: 'PostgreSQL' });
    }

    /* Bare Metal: entra quando algum host tem shape "BM." — bloco próprio na
       navegação, com o quadro dos servidores dimensionados */
    var querBM = cfg.secoesOCI ? cfg.secoesOCI.indexOf('s_baremetal') !== -1
                               : cenarios.some(function (c) { return c.hosts.some(function (h) { return h.bareMetal; }); });
    if (querBM && tpl.sections.s_baremetal) {
      corpo.push(secBareMetal(vars(tpl.sections.s_baremetal), cenarios));
      nav.push({ id: 's_baremetal', titulo: FIXAS.s_baremetal[0], curto: FIXAS.s_baremetal[1], grupo: 'Bare Metal' });
    }

    /* FortiGate: os bundles entram quando algum host traz licença
       "Fortigate - <bundle> - 1 OCPU" no sizing. O slide destaca o nível
       contratado e resume, por host, o bundle e as OCPU licenciadas. */
    var fgHosts = [];
    cenarios.forEach(function (cen) {
      cen.hosts.forEach(function (h) {
        if (h.fortiBundle) fgHosts.push({ cen: cen.nome, h: h });
      });
    });
    var querFG = cfg.secoesOCI ? cfg.secoesOCI.indexOf('s_fortilic') !== -1 : fgHosts.length > 0;
    if (querFG && tpl.sections.s_fortilic) {
      var FG_IDS = { 'FortiCare Premium': 'FORTICARE', ATP: 'ATP', UTP: 'UTP', Enterprise: 'ENTERPRISE' };
      var fgSec = vars(tpl.sections.s_fortilic);
      Object.keys(FG_IDS).forEach(function (b) {
        var k = FG_IDS[b];
        var on = fgHosts.some(function (x) { return x.h.fortiBundle === b; });
        fgSec = fgSec.replace('__FGC_' + k + '__', on ? ' on' : '')
                     .replace('__FG_' + k + '__', on ? '<span class="fg-on">Contratado</span>' : '');
      });
      var multi = cenarios.length > 1;
      var fgLin = fgHosts.map(function (x) {
        return '<strong>' + esc(x.h.nome) + '</strong>' + (multi ? ' (' + esc(x.cen) + ')' : '') +
          ' — ' + esc(x.h.fortiBundle) + ' · ' + nf(x.h.fortiOcpu) +
          (x.h.fortiOcpu === 1 ? ' OCPU licenciada' : ' OCPU licenciadas');
      });
      fgSec = fgSec.replace('__FG_RESUMO__', fgLin.length
        ? '<div class="fg-resumo">Neste dimensionamento: ' + fgLin.join('; ') + '.</div>' : '');
      corpo.push(fgSec);
      nav.push({ id: 's_fortilic', titulo: FIXAS.s_fortilic[0], curto: FIXAS.s_fortilic[1], grupo: 'Fortinet' });
    }

    /* --- Seção 02: ambiente do cliente (gerada) --- */
    if (temAmb) {
    corpo.push(vars(tpl.sections.s_sec_amb));

    /* O comparativo abre a seção: é o slide que resume a proposta e dá ao
       leitor o mapa das opções antes do detalhamento de cada uma. */
    /* Cada slide do ambiente pode ser desligado no passo 3; na ausência do
       flag (uso programático) o comportamento é o de sempre: incluir. */
    /* marca em qual item o bloco do ambiente começa: pode ser o comparativo
       ou, quando ele não existe, o primeiro slide do primeiro cenário */
    var abriuAmb = false;
    if (cfg.incluirComparativo !== false && cenarios.length > 1) {
      corpo.push(secComparativo(cenarios, cfg));
      nav.push({ id: 's_cenarios', titulo: 'Comparativo entre os cenários', curto: 'Comparativo',
                 grupo: grupoAmb, secao: grupoAmb });
      abriuAmb = true;
    }
    cenarios.forEach(function (cen, i) {
      var idx = i + 1;
      /* cada cenário abre o seu próprio bloco, para que os quatro slides não
         se confundam com os do cenário seguinte */
      var gCen = (cenarios.length > 1 ? 'Cenário ' + idx + ' · ' : '') + cen.nome;
      /* cenário único: o nome já está no título dos slides e no rótulo da
         seção — o cabeçalho na navegação seria repetição */
      var mudo = cenarios.length === 1;
      if (cfg.incluirArquitetura !== false && cen.arquitetura) {
        corpo.push(secArquitetura(cen, cfg, idx));
        nav.push({ id: 's_arq_' + idx, titulo: cen.nome + ' — arquitetura', curto: 'Arquitetura', grupo: gCen, sub: true, mudo: mudo });
      }
      if (cfg.incluirFluxo !== false && (cen.hosts.length || cen.mysql || cen.postgres)) {
        corpo.push(secFluxo(cen, cfg, idx));
        nav.push({ id: 's_flx_' + idx, titulo: cen.nome + ' — fluxo de acesso', curto: 'Fluxo de acesso', grupo: gCen, sub: true, mudo: mudo });
      }
      if (cfg.incluirVisao !== false) {
        corpo.push(secVisao(cen, cfg, idx));
        nav.push({ id: 's_vis_' + idx, titulo: cen.nome + ' — visão geral', curto: 'Visão geral', grupo: gCen, sub: true, mudo: mudo });
      }
      if (cfg.incluirInventario !== false) {
        corpo.push(secInventario(cen, cfg, idx));
        nav.push({ id: 's_inv_' + idx, titulo: cen.nome + ' — hosts por função', curto: 'Hosts por função', grupo: gCen, sub: true, mudo: mudo });
      }
      if (cfg.incluirDetalhe !== false) {
        corpo.push(secDetalhe(cen, cfg, idx));
        nav.push({ id: 's_det_' + idx, titulo: cen.nome + ' — hosts detalhados', curto: 'Hosts detalhados', grupo: gCen, sub: true, mudo: mudo });
      }
    });

    /* Sem comparativo (cenário único, ou ele desmarcado), o bloco do ambiente
       ainda precisa de cabeçalho: marca-se o primeiro item que sobrou. */
    if (!abriuAmb) {
      var prim = null;
      for (var iN = 0; iN < nav.length && !prim; iN++) {
        if (nav[iN].sub) prim = nav[iN];
      }
      if (prim) prim.secao = grupoAmb;
    }

    if (cfg.incluirImplantacao !== false) {
      corpo.push(secImplantacao(cenarios, cfg));
      /* grupo próprio: vindo depois dos cenários, reusar o rótulo do ambiente
         reabriria o cabeçalho e o item pareceria pertencer ao último cenário */
      nav.push({ id: 's_impl', titulo: 'Serviços de implantação inclusos',
                 curto: 'Serviços inclusos', grupo: 'Implantação' });
    }
    } /* fim do bloco do ambiente (temAmb) */

    var head = vars(tpl.sections.s0) + '\n' + secSumario(nav, cfg, temOCI, temAmb);

    /* favicon vem embutido no template como data URI, para o HTML exportado
       continuar autocontido — um caminho para public/ quebraria ao abrir o
       arquivo de outra pasta. */
    var favicon = tpl.favicon
      ? '<link rel="icon" href="' + tpl.favicon + '">' +
        '<link rel="apple-touch-icon" href="' + tpl.favicon + '">'
      : '';

    return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      favicon +
      '<title>CCM · Escopo Técnico OCI — ' + esc(cfg.cliente) + '</title>\n' +
      tpl.css + '\n' + SIDEBAR_CSS + '\n</head><body>\n' +
      sidebar(nav, tpl, cfg) + '\n' +
      '<main class="deck-stage" id="deck">\n' + head + '\n' + corpo.join('\n') + '\n</main>\n' +
      barraDeck(tpl, cfg) + '\n' +
      SCROLLSPY + '\n</body></html>';
  }

  global.Builder = { build: build, esc: esc, nf: nf, slug: slug };
})(window);
