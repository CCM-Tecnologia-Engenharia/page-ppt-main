/* ============================================================
   parser.js — normaliza o JSON de dimensionamento do cliente
   ============================================================ */
(function (global) {
  'use strict';

  var N = function (v) {
    if (v === null || v === undefined || v === '') return 0;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return isNaN(n) ? 0 : n;
  };
  var S = function (v) { return (v === null || v === undefined) ? '' : String(v).trim(); };
  var yes = function (v) { return /^(sim|yes|true|1)$/i.test(S(v)); };

  /* Soma todas as chaves que casam com um padrão. O JSON usa nomes variáveis
     por shape: "1 OCPU - PROCESSAMENTO E6", "... E6 - 14H", "COMPUTE AMPERE A1 - OCPU". */
  function sumBy(row, re) {
    var t = 0;
    for (var k in row) { if (re.test(k)) t += N(row[k]); }
    return t;
  }
  function findKey(row, re) {
    for (var k in row) { if (re.test(k)) return k; }
    return null;
  }

    /* Os valores efetivos de storage vêm das chaves dimensionadas por host.
      Os campos de performance e memória de cálculo não entram nesses totais. */
  var RE = {
    /* Shapes de GPU trazem o processador na chave "GPU OCPU" — as OCPU do
       host acompanham o shape (ex.: VM.GPU.A10.1 = 15 OCPU). */
    /* Shapes Bare Metal de tamanho fixo trazem o servidor inteiro numa SKU
       própria: "Optimized - X9 - OCPU POR MES" e "Optimized - X9 - Memory". */
    ocpu:    /^1 OCPU\b|COMPUTE AMPERE A1 - OCPU|GPU\s*OCPU|OCPU POR M[EÊ]S/i,
    ram:     /^1 GB RAM|MEM[ÓO]RIA|-\s*MEMORY\s*$/i,
    /* o host de banco (PaaS) traz o boot na chave "BOOT VOLUME S.O."; as VMs,
       em "1 GB BOOT VOLUME". A chave BOOT VOLUME PERFORMANCE fica de fora:
       é texto (ex.: BALANCED PERFORMANCE), não um volume. */
    boot:    /^1 GB BOOT VOLUME$|^BOOT VOLUME S\.O\.$/i,
    object:  /^1 GB OBJECT STORAGE$/i,
    blkBal:  /BLOCK STORAGE BALANCED/i,
    blkHigh: /BLOCK STORAGE HIGH/i,
    blkLow:  /BLOCK STORAGE LOW/i,
    blkUltra:/BLOCK STORAGE ULTRA/i,
    spla:    /LICENCA WINDOWS SERVER SPLA/i,
    av:      /ANTIVIRUS|ENDPOINT/i,
    tsUnl:   /TS ILIMITADO/i,
    tsUnit:  /LICENCA MENSAL DE TS\s*-\s*UNIDADE/i,
    /* SQL Server é licenciado por pacote de 4 cores, em qualquer edição:
       "LICENCA SQL SERVER STANDARD 4CORE" = N significa N pacotes = N x 4
       cores. A edição vai no nome da chave, e é lida dali. */
    sql:     /LICENCA SQL SERVER\s+(\w+)\s*4\s*CORE/i,
    /* "Fortigate - ATP - 1 OCPU": o bundle FortiGuard vai no meio da chave */
    forti:   /^\s*FORTIGATE\s*-\s*(FORTICARE\s*PREMIUM|ATP|UTP|ENTERPRISE)\s*-\s*1\s*OCPU\s*$/i,
    janela:  /-\s*(\d+)H\s*$/i,
    burst:   /BURSTABLE\s*(\d+(?:[.,]\d+)?)\s*%/i
  };

  /* ---- classificação funcional do host ---- */
  var GRUPOS = [
    { id: 'db', nome: 'Banco de dados', desc: 'Instâncias de banco de dados',
      test: function (h) { return h.tipo === 'OraclePAAS' || h.tipo === 'BDSQL'; } },
    { id: 'ts', nome: 'Publicação — TSPlus', desc: 'Farm de terminal service',
      test: function (h) { return h.tsplus && /(^|-)TS\d*/i.test(h.nome); } },
    { id: 'k8s', nome: 'Cluster Kubernetes', desc: 'Worker nodes do OKE',
      test: function (h) { return /(^|-)OKE|K8S|KUBE/i.test(h.nome); } },
    { id: 'app', nome: 'Aplicação e integração', desc: 'Aplicações, integrações, IIS e NFe',
      test: function (h) { return /APL|APP|(^|-)INT|NFE|WEB|SRV/i.test(h.nome); } },
    { id: 'ad', nome: 'Active Directory', desc: 'Active Directory, DNS e GPOs',
      test: function (h) { return h.servidorAD || /(^|-)AD(\d|$|-)/i.test(h.nome); } },
    { id: 'net', nome: 'Rede e segurança', desc: 'Firewall perimetral e conectividade',
      test: function (h) { return /FW|FIREWALL|FORTI|VPN/i.test(h.nome); } },
    { id: 'out', nome: 'Outros serviços', desc: 'Demais recursos do ambiente',
      test: function () { return true; } }
  ];

  function classificar(h) {
    /* Licença FortiGate ou S.O. FortiOS fazem do host o firewall appliance,
       qualquer que seja o nome — vale antes das regras por nome, que poderiam
       mandá-lo para aplicação (ex.: "SRV-FG"). */
    if (h.fortiBundle || /FORTIOS/i.test(h.so)) {
      return GRUPOS.filter(function (g) { return g.id === 'net'; })[0];
    }
    for (var i = 0; i < GRUPOS.length; i++) { if (GRUPOS[i].test(h)) return GRUPOS[i]; }
    return GRUPOS[GRUPOS.length - 1];
  }

  function shapeCurto(s) {
    return S(s).replace(/^VM\.Standard\./i, '').replace(/^BM\.Standard\./i, 'BM.');
  }
  /* "BALANCED PERFORMANCE" -> "Balanced": o sufixo se repete em toda a coluna
     e só consome largura numa tabela que já é larga. */
  function perfCurto(v) {
    var t = S(v).replace(/\s*PERFORMANCE\s*$/i, '').trim();
    if (!t) return '';
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  }

  /* Retenção de backup: "Nao" no sizing é disco sem política de backup, e
     não um prazo — vira rótulo legível e fica fora do resumo de retenções. */
  var SEM_BACKUP = 'Sem backup';
  function retTxt(v) {
    var t = S(v);
    return /^(nao|não|no)$/i.test(t) ? SEM_BACKUP : t;
  }

  /* nome canônico do bundle, como a Fortinet o escreve */
  function fortiNome(v) {
    var t = S(v).toUpperCase().replace(/\s+/g, '');
    return t === 'FORTICAREPREMIUM' ? 'FortiCare Premium' : t === 'ENTERPRISE' ? 'Enterprise' : t;
  }

  function soCurto(s) {
    var v = S(s);
    return /windows/i.test(v) ? v.replace(/Windows Server\s*/i, 'Windows ') : v;
  }

  /* ---- host de compute (VM / OraclePAAS / BDSQL) ---- */
  function parseHost(row, paas) {
    var h = {};
    h.tipo = S(row.type) || 'VM';
    h.nome = S(row.INSTANCE) || '—';
    h.shape = shapeCurto(row.Shape);
    /* Bare Metal: o shape começa em "BM." — o servidor físico inteiro,
       dedicado, sem hipervisor */
    h.bareMetal = /^BM\./i.test(S(row.Shape));
    h.so = soCurto(row['S.O.']);
    h.ocpu = sumBy(row, RE.ocpu);
    h.ram = sumBy(row, RE.ram);
    /* Quantidade de placas: a linha do sizing traz também "GPU Memory GB" e
       "GPU OCPU", que descrevem o shape e não são placas — ficam de fora. */
    h.gpu = sumBy(row, /GPU(?!\s*(MEMORY|OCPU))/i);
    h.gpuMemory = sumBy(row, /GPU\s*MEMORY/i);
    if (h.gpuMemory) h.ram += h.gpuMemory;

    /* Base Database (PaaS) é cobrado em pacotes: a chave
       "DbaaS Standard - 1 OCPU + 16GB Ram + Licenca" = N significa N OCPU e N x 16 GB de RAM.
       O nome da chave carrega o conteúdo do pacote, então lemos dali. */
    var kd = findKey(row, /^DbaaS\s+(\w+)\s*-/i);
    if (kd) {
      var qtd = N(row[kd]);
      var mo = kd.match(/(\d+)\s*OCPU/i), mr = kd.match(/(\d+)\s*GB\s*Ram/i);
      h.ocpu += qtd * (mo ? N(mo[1]) : 1);
      h.ram += qtd * (mr ? N(mr[1]) : 0);
      h.edicaoDB = (kd.match(/^DbaaS\s+(\w+)/i) || [])[1] || '';
    }
    h.boot = sumBy(row, RE.boot);
    h.object = sumBy(row, RE.object);
    h.blkBal = sumBy(row, RE.blkBal);
    h.blkHigh = sumBy(row, RE.blkHigh);
    h.blkLow = sumBy(row, RE.blkLow);
    h.blkUltra = sumBy(row, RE.blkUltra);
    /* Block volumes da VM: "1 GB BLOCK VOLUME", "... 1", "... 2" e assim por
       diante. As chaves "1 GB BLOCK STORAGE <tier> PERFORMANCE" ficam de fora
       — são a SKU do tier cobrada sobre estes mesmos GB, não disco a mais. */
    h.block = sumBy(row, /^1 GB BLOCK VOLUME(?: \d+)?$/i);
    /* Os block volumes também ficam disponíveis um a um, na ordem do sizing:
       a tabela de hosts mostra cada volume com seu tier, e um total somado
       esconderia que são discos distintos. O índice da chave é preservado
       ("1 GB BLOCK VOLUME 2" -> idx 2) para casar com o PERFORMANCE dele. */
    /* Retenção de backup e replicação cross-region são definidas por disco,
       como na OCI, onde a política de backup e a réplica se aplicam ao volume
       e não à instância: "BOOT VOLUME RETENCAO", "BLOCK VOLUME 2 CROSS REGION".
       Sizings antigos traziam uma RETENCAO única por host — ela vale, então,
       para cada disco que não declare a sua. */
    h.retencao = retTxt(row.RETENCAO);
    h.blocks = Object.keys(row)
      .filter(function (k) { return /^1 GB BLOCK VOLUME(?: \d+)?$/i.test(k) && N(row[k]) > 0; })
      .map(function (k) {
        var idx = N((k.match(/(\d+)\s*$/) || [0, 0])[1]) || 1;
        return { idx: idx, gb: N(row[k]),
                 perf: perfCurto(row['BLOCK VOLUME ' + idx + ' PERFORMANCE']),
                 ret: retTxt(row['BLOCK VOLUME ' + idx + ' RETENCAO']) || h.retencao,
                 crr: yes(row['BLOCK VOLUME ' + idx + ' CROSS REGION']) };
      })
      .sort(function (a, b) { return a.idx - b.idx; });
    /* O Base Database (PaaS) traz também BLOCK/OBJECT STORAGE FRA e DUMP. Elas
       NÃO se somam ao disco: são o detalhamento das áreas que
       "AVAILABLE DATA STORAGE" e "RECOVERY AREA STORAGE" já totalizam — a FRA é
       a própria recovery area, e o dump sai da área de dados. Conferindo pela
       SKU do tier no sizing do BANCORA: HIGH PERFORMANCE = 1736 = boot 200 +
       data 1024 + reco 512, sem FRA nem dump. O mesmo vale para o object, onde
       "1 GB OBJECT STORAGE" já é o total do host. Ficam registradas para quem
       precisar da composição, fora das somas. */
    h.blockFRA = N(row['BLOCK VOLUME FRA (GB)']);
    h.blockDump = N(row['BLOCK VOLUME DUMP (GB)']);
    h.objectFRA = N(row['OBJECT STORAGE FRA (GB)']);
    h.objectDump = N(row['OBJECT STORAGE DUMP (GB)']);

    /* Tier de performance do boot. É texto (ex.: "BALANCED PERFORMANCE"), não
       capacidade — define o IOPS contratado. O tier de cada block volume vai
       junto do próprio volume, em h.blocks. */
    h.bootPerf = perfCurto(row['BOOT VOLUME PERFORMANCE']);
    h.bootRet = retTxt(row['BOOT VOLUME RETENCAO']) || h.retencao;
    h.bootCrr = yes(row['BOOT VOLUME CROSS REGION']);
    /* O host replica quando o sizing marca a chave geral ou qualquer disco. */
    h.crr = yes(row['CROSS REGION REPLICATION']) || h.bootCrr ||
            h.blocks.some(function (b) { return b.crr; });
    h.fsdr = N(row['Full Stack Disaster Recovery Service']);
    h.spla = sumBy(row, RE.spla);
    /* SQL Server: versão e licença. A licença é cobrada em pacotes de 4 cores
       sob SPLA — guardamos os pacotes (como vêm no sizing) e os cores que eles
       cobrem, porque a comparação com as OCPU do host é o que mostra se o
       licenciamento acompanha o compute. A edição sai do nome da chave. */
    h.sqlVersao = S(row['SQL VERSION']);
    var ks = findKey(row, RE.sql);
    if (ks) {
      h.sqlPacks = N(row[ks]);
      h.sqlCores = h.sqlPacks * 4;
      h.sqlEdicao = ((ks.match(RE.sql) || [])[1] || '').replace(/^(\w)(\w*)$/, function (_, a, b) {
        return a.toUpperCase() + b.toLowerCase();
      });
    }
    h.av = sumBy(row, RE.av);
    h.tsUnl = sumBy(row, RE.tsUnl);
    h.tsUnit = sumBy(row, RE.tsUnit);
    h.tsplus = yes(row.TSPlus);
    h.usuarios = N(row.USUARIOS);
    h.servidorAD = yes(row['Servidor AD']);
    h.dbVersao = S(row['Database Version']);
    /* storage do Base Database Service: área de dados e a FRA (recovery area),
       dimensionadas à parte do block storage das VMs */
    h.dataStorage = N(row['AVAILABLE DATA STORAGE (GB)']);
    h.recoveryStorage = N(row['RECOVERY AREA STORAGE (GB)']);
    h.horasDeploy = N(row['Horas Deploy']);
    h.horasDBA = N(row['Horas DBA']);
    h.horasAD = N(row['Horas AD']);
    h.horasTS = N(row['Horas TSPlus']);
    h.horasFW = N(row['Horas Fortigate']);
    /* Licença FortiGate: a chave "Fortigate - <bundle> - 1 OCPU" = N licencia
       N OCPU do appliance naquele bundle. Sem a chave de quantidade, o nome do
       bundle em "Licenca Fortigate" vale para as OCPU do host. */
    h.fortiBundle = ''; h.fortiOcpu = 0;
    for (var kfg in row) {
      var mf = kfg.match(RE.forti);
      if (mf && N(row[kfg]) > 0) { h.fortiBundle = fortiNome(mf[1]); h.fortiOcpu = N(row[kfg]); break; }
    }
    if (!h.fortiBundle) {
      var lf = S(row['Licenca Fortigate']).match(RE.forti);
      if (lf) { h.fortiBundle = fortiNome(lf[1]); h.fortiOcpu = h.ocpu; }
    }
    h.dataguard = yes(row.DataGuard);
    /* Alternativa de contingência na Standard Edition, onde o Data Guard não
       está disponível: o PDB é atualizado por refresh a partir do primário. */
    h.refreshPdb = yes(row['Refresh PDB']);
    /* Autonomous Recovery Service — backup gerenciado do Base Database. A
       chave de cobrança (GB/mês) diz o nível contratado: a "Zero Data Loss"
       inclui a proteção do redo em tempo real; a outra é o serviço padrão.
       As demais chaves são a memória de cálculo do consumo: full, incremental
       e redo diários, as cópias que cabem na retenção (o "(3x)" do nome da
       chave), a compressão e a margem de segurança. */
    var arsZdl = N(row['Oracle Database Zero Data Loss Autonomous Recovery Service']);
    var arsStd = N(row['Oracle Database Autonomous Recovery Service']);
    h.ars = null;
    if (arsZdl > 0 || arsStd > 0) {
      var kArs = function (re) { var k = findKey(row, re); return { v: k ? N(row[k]) : 0, k: k || '' }; };
      var mult = function (k) { return N((k.match(/\((\d+)\s*x\)/i) || [0, 0])[1]); };
      var aFull = kArs(/^Total Backup Full/i), aInc = kArs(/^Total Backup Incrementa/i),
          aRedo = kArs(/^Total Backup Redo/i), aMar = kArs(/^Margem de Seguran/i);
      h.ars = {
        zdl: arsZdl > 0, gb: arsZdl || arsStd,
        retencao: S(row['Dias de Retencao Oracle Database Autonomous Recovery Service']),
        full: N(row['FULL BACKUP (GB)']), inc: N(row['INCREMENTAL DIARIO (GB)']),
        redo: N(row['REDO LOG DIARIO (GB)']), ratio: N(row['Backup Compression Ratio']),
        totFull: aFull.v, xFull: mult(aFull.k), totInc: aInc.v, xInc: mult(aInc.k),
        totRedo: aRedo.v, xRedo: mult(aRedo.k),
        comprimido: N(row['Total Backup Comprimido (GB)']),
        margem: aMar.v, margemPct: N((aMar.k.match(/(\d+(?:[.,]\d+)?)\s*%/) || [0, 0])[1])
      };
    }
    /* Contingência do SQL Server. São as duas alternativas do sizing: o
       Always On replica em tempo real com failover automático; o Log Shipping
       envia o log em intervalos e restaura no secundário. A linha do host traz
       a chave "AlwaysOn" (Sim/Nao); o Log Shipping não tem flag própria por
       host e é sinalizado pelas tarefas de implantação, que deixam de ser
       nulas quando o serviço entra no escopo. */
    h.alwaysOn = yes(row.AlwaysOn);
    h.logShipping = yes(row['Log Shipping para Replicacao']) ||
      Object.keys(row).some(function (k) {
        return /Log Shipping/i.test(k) && S(row[k]) !== '' && !/^(nao|não)$/i.test(S(row[k]));
      });
    /* O boot do PaaS traz o tier em boot_volume_vpu (bloco oracle_paas_data, no
       topo do JSON), não na chave das VMs. Esse bloco descreve UM serviço, então
       só vale para o host PaaS — aplicá-lo a toda linha carimbaria as VMs com o
       tier do banco. */
    if (!h.bootPerf && h.tipo === 'OraclePAAS') {
      h.bootPerf = perfCurto((paas || {}).boot_volume_vpu);
    }

    /* janela de operação: chaves com sufixo "- 14H" indicam desligamento programado */
    var k = findKey(row, RE.janela);
    h.janela = k ? (k.match(RE.janela)[1] + 'h') : '24h';

    /* Burstable: a SKU de OCPU traz a base no nome da chave —
       "1 OCPU - PROCESSAMENTO E6 - BURSTABLE 12,5%". As OCPU já entram na
       soma acima; aqui guardamos só a base (12,5% ou 50%), que define quanto
       do núcleo é garantido e é por ela que a OCI cobra. */
    var kb = findKey(row, RE.burst);
    h.burstable = kb && N(row[kb]) > 0 ? kb.match(RE.burst)[1].replace('.', ',') + '%' : '';

    var lic = [];
    if (h.tipo === 'OraclePAAS') {
      lic.push('Oracle ' + (h.edicaoDB || 'Standard'));
    }
    if (h.sqlPacks) lic.push('SQL ' + (h.sqlEdicao || 'Standard') + ' ' + h.sqlCores + ' cores');
    if (h.fortiBundle) lic.push('FortiGate ' + h.fortiBundle + ' ' + h.fortiOcpu + ' OCPU');
    if (h.spla) lic.push('SPLA ' + h.spla);
    if (h.tsUnl) lic.push('TS ilimitado');
    if (h.tsUnit) lic.push('TS ' + h.tsUnit + ' usuário' + (h.tsUnit > 1 ? 's' : ''));
    h.licencas = lic.length ? lic.join(' · ') : '—';

    h.grupo = classificar(h);
    return h;
  }

  /* ---- linhas type=SERVICOS: recursos avulsos, não são hosts ---- */
  function parseServico(row) {
    var itens = [];
    for (var k in row) {
      if (/^(type|Descricao|Horas Deploy|Horas DBA|Horas AD)$/i.test(k)) continue;
      var v = row[k];
      if (v === 0 || v === '' || v === null || v === undefined) continue;
      if (/^(nao|não|no|false)$/i.test(String(v))) continue;
      itens.push({ nome: k, valor: v });
    }
    /* as horas de DBA e de AD também são serviço executado — como nos hosts,
       entram no total de horas do cenário */
    return { descricao: S(row.Descricao) || 'Serviço', itens: itens,
             horas: N(row['Horas Deploy']) + N(row['Horas DBA']) + N(row['Horas AD']) };
  }

  /* ---- DevOps: esteira de entrega sobre o OKE ----
     O sizing traz uma linha SERVICOS "DevOps" com os componentes marcados
     ("Git Oracle", "CICD", "ArgoCD", "Repository", "OCIR" = Sim) e, em linhas
     próprias, os serviços que a esteira usa: OCI Vault, OCI Certifications e
     OCI Container Registry. A linha com o cluster Kubernetes também é parte
     dela — é o destino do deploy. Todas essas linhas, horas incluídas, são
     escopo DevOps; Outbound e demais serviços avulsos ficam de fora. */
  var DEVOPS_FLAGS = [
    { re: /^GIT/i,               nome: 'Repositório Git',          servico: 'OCI DevOps · Code Repositories' },
    { re: /^CI\s*\/?\s*CD$/i,    nome: 'Esteira CI/CD',            servico: 'OCI DevOps · Build e Deployment Pipelines' },
    { re: /ARGO/i,               nome: 'GitOps',                   servico: 'Argo CD no cluster OKE' },
    { re: /^REPOSITORY$/i,       nome: 'Repositório de artefatos', servico: 'OCI Artifact Registry' },
    { re: /^OCIR$/i,             nome: 'Registro de imagens',      servico: 'OCI Container Registry (OCIR)' }
  ];
  var DEVOPS_LINHAS = [
    { re: /VAULT/i,                     nome: 'Chaves e segredos',   servico: 'OCI Vault' },
    { re: /CERTIFICA/i,                 nome: 'Certificados TLS',    servico: 'OCI Certificates' },
    { re: /CONTAINER\s*REGISTRY|\bOCIR\b/i, nome: 'Registro de imagens', servico: 'OCI Container Registry (OCIR)' }
  ];
  var RE_K8S = /KUBERNETES/i;

  function parseDevops(rows, hosts) {
    if (!rows.some(function (r) { return /DEVOPS/i.test(S(r.Descricao)); })) return null;
    var itens = [], horas = 0;
    var item = function (nome, servico, detalhe, h) {
      /* o OCIR aparece como flag na linha DevOps e como linha própria:
         é o mesmo serviço, e as duas fontes viram um item só */
      var ex = itens.filter(function (i) { return i.servico === servico; })[0];
      if (ex) {
        if (detalhe) ex.detalhe = ex.detalhe ? ex.detalhe + ' · ' + detalhe : detalhe;
        ex.horas += h;
        return;
      }
      itens.push({ nome: nome, servico: servico, detalhe: detalhe || '', horas: h });
    };

    rows.forEach(function (r) {
      var desc = S(r.Descricao), h = N(r['Horas Deploy']);
      var temK8s = Object.keys(r).some(function (k) { return RE_K8S.test(k) && N(r[k]) > 0; });

      if (/DEVOPS/i.test(desc)) {
        Object.keys(r).forEach(function (k) {
          if (!yes(r[k])) return;
          var f = DEVOPS_FLAGS.filter(function (x) { return x.re.test(k); })[0];
          item(f ? f.nome : k, f ? f.servico : k, 'Incluso', 0);
        });
        var obj = N(r['1 GB OBJECT STORAGE']);
        if (obj) item('Armazenamento de artefatos', 'Object Storage', obj + ' GB', 0);
        horas += h;
        return;
      }

      var lin = DEVOPS_LINHAS.filter(function (x) { return x.re.test(desc); })[0];
      if (lin) {
        var oc = sumBy(r, RE.ocpu), ram = sumBy(r, RE.ram);
        var det = oc ? [shapeCurto(r.Shape), oc + ' OCPU', ram + ' GB RAM'].filter(Boolean).join(' · ') : 'Incluso';
        item(lin.nome, lin.servico, det, h);
        horas += h;
        return;
      }

      if (temK8s) {
        var tipo = N(r['Oracle Container Engine for Kubernetes - Enhanced Cluster']) > 0 ? 'Enhanced'
                 : N(r['Oracle Container Engine for Kubernetes - Basic']) > 0 ? 'Basic' : '';
        /* worker nodes: os hosts do grupo k8s descrevem shape e tamanho; sem
           eles, vale a quantidade declarada na linha */
        var nodes = hosts.filter(function (x) { return x.grupo.id === 'k8s'; });
        var qtd = nodes.length || N(r['Nodes Kubernetes']);
        var det2 = qtd ? qtd + (qtd === 1 ? ' worker node' : ' worker nodes') : '';
        var uni = nodes.length && nodes.every(function (x) {
          return x.shape === nodes[0].shape && x.ocpu === nodes[0].ocpu && x.ram === nodes[0].ram;
        });
        if (uni) det2 += ' · ' + nodes[0].shape + ' · ' + nodes[0].ocpu + ' OCPU · ' + nodes[0].ram + ' GB RAM cada';
        item('Orquestração', 'OKE' + (tipo ? ' — ' + tipo + ' cluster' : ''), det2, h);
        horas += h;
      }
    });
    return { itens: itens, horas: horas };
  }

  /* ---- MySQL HeatWave (PaaS) ----
     Vem numa linha SERVICOS: a chave "MySQL Database - <shape>" = N traz o
     shape no nome e, no valor, as instâncias do DB System — com alta
     disponibilidade são 3 (primária + 2 secundárias). "MySQL Database -
     Storage" é o total das instâncias. O HeatWave Cluster ("Nodes Cluster
     HeatWave.32GB" = N) e o Lakehouse são opcionais da mesma linha. */
  function parseMysql(rows) {
    var r = null, kShape = null;
    rows.forEach(function (x) {
      if (r) return;
      var k = findKey(x, /^MySQL Database\s*-\s*.*ECPU/i);
      if (k && N(x[k]) > 0) { r = x; kShape = k; }
    });
    if (!r) return null;
    var inst = N(r[kShape]);
    var kHw = findKey(r, /^Nodes Cluster HeatWave/i);
    var hwNodes = kHw ? N(r[kHw]) : 0;
    if (!hwNodes) hwNodes = N(r['OCI - HeatWave']);
    var heatwave = yes(r['Habilita HeatWave Cluster']) || hwNodes > 0;
    var storage = N(r['MySQL Database - Storage']);
    return {
      descricao: S(r.Descricao) || 'MySQL',
      shape: kShape.replace(/^MySQL Database\s*-\s*/i, '').replace(/(\d)GB/i, '$1 GB'),
      instancias: inst,
      ha: yes(r['Alta Disponibilidade MySQL']),
      storage: storage,
      storagePorInst: inst ? storage / inst : storage,
      expansao: yes(r['MySQL Database - Storage Expansion']),
      expansaoMax: N(r['MySQL Database - Storage - Max']),
      backup: N(r['MySQL DATABASE - STANDARD - Backup Storage']),
      retencao: S(r['Retencao Storage MySQL']),
      crossRegion: yes(r['Cross Region MySQL']),
      heatwave: heatwave,
      heatwaveNodes: heatwave ? hwNodes : 0,
      heatwaveShape: kHw ? ((kHw.match(/(HeatWave\.\S+)/i) || [])[1] || '') : '',
      heatwaveGB: N(r['OCI - HeatWave - Storage - 1GB']),
      lakehouse: yes(r['MySQL Lakehouse - Storage']),
      lakehouseGB: N(r['OCI - MySQL Lakehouse - Storage - 1GB']),
      object: N(r['1 GB OBJECT STORAGE']),
      horasDeploy: N(r['Horas Deploy']),
      horasDBA: N(r['Horas DBA']),
      horas: N(r['Horas Deploy']) + N(r['Horas DBA'])
    };
  }

  /* ---- OCI Database with PostgreSQL (PaaS) ----
     Também numa linha SERVICOS: "Nodes por Cluster PostgreSQL" = N (e a SKU
     "Database PostgreSQL - X86" = N) são os nós do DB System — com mais de um,
     há primário e réplicas com failover automático. As chaves de OCPU e RAM
     da linha são o total dos nós; o storage é o Database Optimized Storage,
     com o tier de IOPS em "Performance Tier". */
  function parsePostgres(rows) {
    var r = rows.filter(function (x) {
      return N(x['Database PostgreSQL - X86']) > 0 || N(x['Nodes por Cluster PostgreSQL']) > 0;
    })[0];
    if (!r) return null;
    var nodes = N(r['Nodes por Cluster PostgreSQL']) || N(r['Database PostgreSQL - X86']);
    var ocpu = sumBy(r, RE.ocpu), ram = sumBy(r, RE.ram);
    return {
      descricao: S(r.Descricao) || 'PostgreSQL',
      nodes: nodes,
      ha: nodes > 1,
      shape: shapeCurto(S(r['Forma de PostgreSQL']).replace(/^PostgreSQL\./i, '')),
      ocpuNode: nodes ? ocpu / nodes : ocpu,
      ramNode: nodes ? ram / nodes : ram,
      tier: S(r['Performance Tier']),
      storage: N(r['Tamanho Inicial do Banco PostgreSQL (GB)']),
      retencao: S(r['Retencao Backup PostgreSQL']),
      crossRegion: yes(r['Cross Region PostgreSQL']),
      object: N(r['1 GB OBJECT STORAGE']),
      horasDeploy: N(r['Horas Deploy']),
      horasDBA: N(r['Horas DBA']),
      horas: N(r['Horas Deploy']) + N(r['Horas DBA'])
    };
  }

  /* ---- linhas "<HOST>-STANDBY": a réplica do host na região de DR ----
     Com Full Stack DR, o sizing acrescenta para cada servidor protegido uma
     linha sem shape nem compute: a VM não roda na região de DR (instância
     "moving"), e o que se contrata ali é o storage replicado — block em Lower
     Cost, que é como a OCI cobra a réplica — mais o FSDR por OCPU protegida.
     Não são hosts: contá-las como máquinas inflaria o inventário e o fluxo
     de acesso com servidores que não existem na produção. */
  function isStandby(row) {
    /* Banco (Oracle PaaS / SQL) com sufixo -STANDBY não é réplica do FSDR: é
       um DB System real, ligado na região secundária e atualizado por Refresh
       PDB (ou Data Guard). Tem compute, licença e storage próprios — é host. */
    if (/^(OraclePAAS|BDSQL)$/i.test(S(row.type))) return false;
    if (/-STANDBY$/i.test(S(row.INSTANCE))) return true;
    return /^N\/?A$/i.test(S(row.Shape)) && N(row['Full Stack Disaster Recovery Service']) > 0;
  }
  function parseStandby(row) {
    var nome = S(row.INSTANCE) || '—';
    return {
      nome: nome,
      origem: nome.replace(/-STANDBY$/i, ''),
      fsdr: N(row['Full Stack Disaster Recovery Service']),
      blkLow: sumBy(row, RE.blkLow),
      object: sumBy(row, RE.object),
      boot: sumBy(row, RE.boot)
    };
  }

  /* ---- entrada principal ---- */
  function parse(json, meta) {
    meta = meta || {};
    var data = (json && json.data) || [];
    var hosts = [], servicos = [], standby = [], linhasServ = [];

    data.forEach(function (row) {
      if (S(row.type).toUpperCase() === 'SERVICOS') { servicos.push(parseServico(row)); linhasServ.push(row); }
      else if (isStandby(row)) standby.push(parseStandby(row));
      else hosts.push(parseHost(row, json && json.oracle_paas_data));
    });
    /* cada réplica aponta para o host que protege, e vice-versa */
    standby.forEach(function (r) {
      var h = hosts.filter(function (x) { return x.nome.toUpperCase() === r.origem.toUpperCase(); })[0];
      if (h) { h.standby = r; r.host = h; }
    });
    /* Banco standby (Refresh PDB / Data Guard): "<BANCO>-STANDBY" aponta para
       o primário de mesmo nome, e o primário passa a conhecer o seu standby. */
    hosts.forEach(function (h) {
      if (h.tipo !== 'OraclePAAS' && h.tipo !== 'BDSQL') return;
      if (!/-STANDBY$/i.test(h.nome)) return;
      var nomeOrig = h.nome.replace(/-STANDBY$/i, '').toUpperCase();
      var p = hosts.filter(function (x) { return x !== h && x.nome.toUpperCase() === nomeOrig; })[0];
      h.dbStandby = { origem: p ? p.nome : h.nome.replace(/-STANDBY$/i, ''),
                      modo: h.dataguard ? 'Data Guard' : h.refreshPdb ? 'Refresh PDB' : '' };
      if (p) p.dbStandbyDe = h.nome;
    });

    var grupos = [];
    GRUPOS.forEach(function (g) {
      var membros = hosts.filter(function (h) { return h.grupo.id === g.id; });
      if (membros.length) grupos.push({ id: g.id, nome: g.nome, desc: g.desc, hosts: membros });
    });

    var tot = {
      hosts: hosts.length, ocpu: 0, ram: 0, boot: 0, object: 0,
      blkBal: 0, blkHigh: 0, blkLow: 0, blkUltra: 0, block: 0,
      dataStorage: 0, recoveryStorage: 0,
      spla: 0, av: 0, tsUnl: 0, tsUnit: 0, usuarios: 0,
      sqlPacks: 0, sqlCores: 0,
      ocpu24: 0, ocpuRed: 0, horas: 0, windows: 0, linux: 0,
      burstHosts: 0, ocpuBurst: 0
    };
    hosts.forEach(function (h) {
      tot.ocpu += h.ocpu; tot.ram += h.ram; tot.boot += h.boot; tot.object += h.object;
      tot.blkBal += h.blkBal; tot.blkHigh += h.blkHigh; tot.blkLow += h.blkLow;
      tot.blkUltra += h.blkUltra; tot.block += h.block;
      /* Áreas do Base Database: são disco do banco e entravam apenas na tabela
         dele — sem isso, o total de discos do cenário ficava incompleto. */
      tot.dataStorage += h.dataStorage; tot.recoveryStorage += h.recoveryStorage;
      tot.spla += h.spla; tot.av += h.av; tot.tsUnl += h.tsUnl; tot.tsUnit += h.tsUnit;
      tot.sqlPacks += (h.sqlPacks || 0); tot.sqlCores += (h.sqlCores || 0);
      tot.usuarios += h.usuarios;
      if (h.janela === '24h') tot.ocpu24 += h.ocpu; else tot.ocpuRed += h.ocpu;
      if (h.burstable) { tot.burstHosts++; tot.ocpuBurst += h.ocpu; }
      tot.horas += h.horasDeploy + h.horasDBA + h.horasAD + h.horasTS + h.horasFW;
      if (/windows/i.test(h.so)) tot.windows++; else if (h.so) tot.linux++;
    });
    servicos.forEach(function (s) { tot.horas += s.horas; });
    /* Disco em uso: boot volume + os block volumes numerados.

       As chaves "1 GB BLOCK STORAGE BALANCED/HIGH/LOW/ULTRA PERFORMANCE" NÃO
       entram: são a SKU do tier de performance cobrada sobre esses mesmos GB,
       não capacidade adicional. Somá-las contaria o disco duas vezes — no host
       "Banco de dados" do cenário OKE, BALANCED PERFORMANCE = 300 é exatamente
       o boot (100) mais o BLOCK VOLUME 1 (200). Os valores por tier seguem
       disponíveis em blkBal/blkHigh/blkLow/blkUltra para quem precisa da
       composição de performance. */
    /* Discos do ambiente: boot volume, block volumes e as áreas do Base
       Database (dados e recovery). Só isso — as chaves "BLOCK STORAGE <tier>
       PERFORMANCE" são SKU cobrada sobre esses mesmos GB, não capacidade. */
    tot.disco = tot.boot + tot.block + tot.dataStorage + tot.recoveryStorage;
    /* Object storage, contado à parte: é a cópia dos discos, e somado a eles
       apareceria como capacidade em uso que não existe. */
    tot.backup = tot.object;
    tot.storage = tot.disco + tot.object;

    /* Região de DR: somada à parte, pelo mesmo motivo do object — é cópia
       do ambiente, não capacidade em uso na produção. */
    tot.dr = { replicas: standby.length, fsdr: 0, blkLow: 0, object: 0 };
    standby.forEach(function (r) {
      tot.dr.fsdr += r.fsdr; tot.dr.blkLow += r.blkLow; tot.dr.object += r.object;
    });
    hosts.forEach(function (h) { if (!h.standby) tot.dr.fsdr += h.fsdr; });
    /* discos replicados para a outra região, contados um a um */
    tot.crrDiscos = 0; tot.crrGB = 0;
    hosts.forEach(function (h) {
      if (h.bootCrr && h.boot) { tot.crrDiscos++; tot.crrGB += h.boot; }
      h.blocks.forEach(function (b) { if (b.crr) { tot.crrDiscos++; tot.crrGB += b.gb; } });
    });
    /* retenções distintas praticadas nos discos, na ordem em que aparecem */
    tot.retencoes = [];
    hosts.forEach(function (h) {
      [h.bootRet].concat(h.blocks.map(function (b) { return b.ret; })).forEach(function (r) {
        if (r && r !== SEM_BACKUP && tot.retencoes.indexOf(r) === -1) tot.retencoes.push(r);
      });
    });

    /* Conectividade: FastConnect e MPLS são opcionais e só entram no fluxo de
       acesso quando o JSON os declara — via linha SERVICOS ou servicos_data. */
    var sd = (json && json.servicos_data) || {};
    var temNasLinhas = function (re) {
      return servicos.some(function (s) {
        return re.test(s.descricao) || s.itens.some(function (i) { return re.test(i.nome); });
      });
    };
    var fc = N(sd.fast_connect) > 0 || temNasLinhas(/FAST\s*CONNECT/i);
    /* WAF e Load Balancer vêm como linhas SERVICOS (ex.: "LB+WAF") ou em
       servicos_data. O WAF é o que autoriza publicar na internet: sem ele o
       acesso é exclusivamente por VPN. */
    var waf = N(sd.waf) > 0 || N(sd.web_application_firewall) > 0 ||
              N((json.dimensionamento_data || {}).web_application_firewall) > 0 ||
              temNasLinhas(/\bWAF\b|WEB APPLICATION FIREWALL/i);
    var lb = N(sd.loadbalancer) > 0 || temNasLinhas(/LOAD\s*BALANCER/i);
    var oke = N(sd.kubernetes) > 0 || N(sd.nodes_kubernetes) > 0 ||
              temNasLinhas(/KUBERNETES|\bOKE\b/i);

    var conect = {
      fastconnect: fc,
      waf: waf,
      loadbalancer: lb,
      kubernetes: oke,
      /* O MPLS é a malha que leva as unidades até o ponto de presença de
         interconexão — sem ela o FastConnect não tem como ser alcançado.
         Por isso ele é implícito sempre que houver FastConnect, mesmo que o
         dimensionamento não cobre o link (normalmente já contratado). */
      mpls: fc || temNasLinhas(/MPLS/i),
      mplsDeclarado: temNasLinhas(/MPLS/i),
      vpn: temNasLinhas(/VPN/i),
      /* Continuidade entre regiões: FSDR orquestra a virada; a replicação
         cross-region dos discos é o que ele usa para recriar as VMs. */
      fsdr: standby.length > 0 || tot.dr.fsdr > 0 || N(sd.fsdr) > 0,
      crr: hosts.some(function (h) { return h.crr; }),
      /* instâncias burstable (base de 12,5% ou 50%) — liga o slide do tema */
      burstable: tot.burstHosts > 0
    };

    /* Detalhes exibidos nas caixas do desenho (capacidade do LB, recursos do WAF) */
    var itemPorNome = function (re) {
      for (var i = 0; i < servicos.length; i++) {
        for (var j = 0; j < servicos[i].itens.length; j++) {
          if (re.test(servicos[i].itens[j].nome)) return servicos[i].itens[j].nome;
        }
      }
      return '';
    };
    var mbps = (itemPorNome(/LOAD\s*BALANCER/i).match(/(\d+)\s*(Mbps|Gbps)/i) || []);
    conect.lbCapacidade = mbps.length ? (mbps[1] + ' ' + mbps[2]) : '';
    conect.wafBot = /BOT MANAGEMENT/i.test(itemPorNome(/BOT MANAGEMENT/i));
    conect.wafCert = /CERTIFICADO/i.test(itemPorNome(/WAF Certificado/i));
    conect.okeNodes = hosts.filter(function (h) { return /OKE|K8S|KUBE/i.test(h.nome); }).length ||
                      N(sd.nodes_kubernetes);

    /* Perfil do ambiente, usado para escolher o desenho do fluxo de acesso.

       A publicação por TSPlus tem dois arranjos:
       · AD com usuários de TSPlus  → o próprio AD é o Balancer/Farm e servidor
         de arquivos, e distribui as sessões entre os servidores de TS;
       · sem AD, mas TS/APP com usuários → são terminal services diretos, sem
         camada de farm.
       Nos dois casos o acesso entra pela internet (Internet Gateway), nunca
       por VPN — o TSPlus é publicado. */
    var comUsuarios = function (h) { return h.tsplus && h.usuarios > 0; };
    var adFarm = hosts.filter(function (h) {
      return h.grupo.id === 'ad' && comUsuarios(h);
    })[0] || null;
    var tsPublicados = hosts.filter(function (h) {
      return h.grupo.id !== 'ad' && comUsuarios(h);
    });

    var temTS = hosts.some(function (h) { return h.grupo.id === 'ts'; });
    var temAD = hosts.some(function (h) { return h.grupo.id === 'ad'; });

    return {
      nome: meta.nome || 'Cenário',
      descricao: meta.descricao || '',
      hosts: hosts,
      /* réplicas na região de DR (linhas -STANDBY), fora da lista de hosts */
      standby: standby,
      grupos: grupos,
      servicos: servicos,
      totais: tot,
      conectividade: conect,
      temTS: temTS,
      temAD: temAD,
      /* AD que acumula papel de Balancer/Farm e arquivos (tem usuários TSPlus) */
      adFarm: adFarm,
      /* servidores de terminal service publicados (TS ou APP com usuários) */
      tsPublicados: tsPublicados,
      /* há publicação TSPlus quando algum host tem usuários — com ou sem AD */
      tsplus: !!(adFarm || tsPublicados.length),
      /* "farm" = o AD faz o balanceamento das sessões antes dos servidores TS */
      farm: !!(adFarm && tsPublicados.length),
      /* esteira DevOps (null quando o sizing não traz a linha "DevOps") */
      devops: parseDevops(linhasServ, hosts),
      /* MySQL HeatWave gerenciado (null quando o sizing não traz o DB System) */
      mysql: parseMysql(linhasServ),
      /* OCI Database with PostgreSQL (null quando o sizing não traz o DB System) */
      postgres: parsePostgres(linhasServ),
      bruto: json
    };
  }

  global.Parser = { parse: parse, N: N, S: S, GRUPOS: GRUPOS };
})(window);
