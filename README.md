# Gerenciador de Apresentações OCI — CCM Tecnologia

Ferramenta para gerar apresentações de escopo técnico OCI a partir dos JSONs de
dimensionamento do cliente. A parte institucional da OCI é fixa; a parte do
ambiente é gerada conforme o JSON importado.

## Como usar

Execute `iniciar.bat` (ou `node server.js`) e abra
<http://127.0.0.1:8765/gerenciador.html>.

> O servidor é necessário por dois motivos: aberto por `file://`, o navegador
> bloqueia a leitura de `assets/template.json`; e é o servidor que grava as
> apresentações salvas. Um servidor apenas estático (como `python -m
> http.server`) exibe a página, mas não salva.

O fluxo tem quatro passos:

1. **Importar cenários** — comece pela lista **Apresentações salvas**, que traz
   o que já foi gerado antes: abrir uma repõe os cenários, os dados do cliente e
   as seções exatamente como estavam da última vez. Para um cliente novo,
   arraste um ou mais `.json`. Cada arquivo vira um
   cenário. Dê a cada um um nome e uma descrição curta (ex.: "VPN + TSPlus"),
   que aparecem nos títulos e no comparativo. Envie aqui também a **imagem da
   arquitetura** de cada cenário (PNG ou SVG, até 4 MB) — ela vira o primeiro
   slide daquele cenário, e o título do slide é editável. Sem imagem, o cenário
   é gerado sem o slide de arquitetura.
2. **Dados do cliente** — nome, data e textos da capa. A data já vem preenchida
   com o dia de hoje. O nome alimenta capa, rodapés e títulos de seção. Escolha
   aqui o cenário recomendado.
3. **Seções** — desmarque as seções institucionais que não usar nesta reunião.
   A **Migração de banco IaaS para PaaS** é a exceção: começa desmarcada, o
   dimensionamento nunca a marca e o "todas" geral não a inclui — só entra
   quando marcada à mão. O slide lê o banco Oracle PaaS do JSON (host
   `OraclePAAS` da lista `data` ou, sem ele, `oracle_paas_data`) para o quadro
   "Neste dimensionamento" e para o alvo do passo "Ajuste para produção".
4. **Gerar e exportar** — pré-visualize e baixe o HTML, que é autocontido
   (imagens e CSS embutidos) e abre em qualquer navegador. Ao gerar, a
   apresentação é **salva automaticamente** em `cenarios/`, com o nome do
   cliente (ex.: `grupo-imediato.ccm.json`), e passa a aparecer na lista do
   passo 1. Gerar de novo para o mesmo cliente sobrescreve o que estava lá.

### Apresentações salvas

O arquivo guarda o JSON **bruto** de cada dimensionamento, não o resultado já
processado: o parser evolui junto com a aplicação, e reabrir uma apresentação
antiga a reconstrói com as colunas e seções atuais. Junto vão o nome do cliente,
os textos da capa, as imagens de arquitetura e quais seções estavam marcadas.

Os `.ccm.json` convivem com os `.json` de dimensionamento na mesma pasta — o
sufixo separa o que a aplicação gravou do que é importado à mão.

### Autonomous Recovery Service

O slide **Autonomous Recovery Service** (bloco *Oracle Database*) explica os
dois níveis do backup gerenciado do Oracle PaaS: o **Autonomous Recovery
Service** padrão (incrementais + backups periódicos de archive log) e o **Zero
Data Loss Autonomous Recovery Service** (que envia o redo em tempo real, com
perda abaixo de 1 segundo). Uma animação em SVG mostra os dois fluxos lado a
lado e a janela de perda de cada um no momento de uma falha.

O nível do cliente sai da chave de cobrança do host `OraclePAAS`
(`Oracle Database Zero Data Loss Autonomous Recovery Service` ou
`Oracle Database Autonomous Recovery Service`). O nível contratado aparece
destacado e o outro, esmaecido. O quadro *Neste dimensionamento* mostra a memória de
cálculo: full, incremental e redo × cópias na retenção, compressão, margem e
total em GB/mês. Sem host detalhado, vale o `oracle_paas_data`
(`recovery_service_tier`, `total_backup_*`). A seção vem marcada no passo 3
quando o sizing traz consumo de Recovery Service.

## Estrutura da apresentação gerada

Capa · Roteiro

**01 — Cloud (fixa, opcional por seção)**
Cloud Architecture · O que é a OCI · Regiões no Brasil · Plataformas suportadas ·
Multi Cloud · Instâncias burstable · Fault Domains & Regiões · Storage replicado automaticamente ·
Full Stack Disaster Recovery · Cross Region Replication · Cloud Advisor · Compliance · Cloud Guard · Infraestrutura para IA ·
CCM — Expertise em OCI

**02 — Ambiente do cliente (gerada do JSON)**
Para cada cenário: arquitetura (se houver imagem) · fluxo de acesso · visão
geral (KPIs e distribuição) · hosts por função · hosts detalhados. Depois:
comparativo (só com 2+ cenários) e serviços de implantação.

### Fluxo de acesso

Desenhado em SVG a partir dos hosts do próprio JSON — nomes, shapes, OCPU,
RAM e janela saem do dimensionamento. O desenho é escolhido pelo perfil do
cenário:

- **Com publicação TSPlus** — um host com `TSPlus = Sim` e usuários define o
  arranjo. Como TSPlus é serviço publicado, a entrada é sempre pelo
  **Internet Gateway**, nunca por VPN:
  - **AD com usuários de TSPlus** → esse AD acumula os papéis de diretório,
    **balancer do farm e servidor de arquivos**, e distribui as sessões:
    `local → internet → Internet Gateway → firewall → AD (balancer/farm) →
    terminal services`.
  - **Sem AD, mas TS/APP com usuários** → terminal services diretos, sem camada
    de balancer; a autenticação permanece no ambiente do cliente (premissa a
    validar no slide).
- **Sem TSPlus** — acesso direto às cargas na VCN, seguindo o modelo *Acesso
  privado via MPLS e FastConnect*.

A conectividade vem do JSON (linha `SERVICOS` ou `servicos_data.fast_connect`)
e a cadeia se monta com o que existir:

| No JSON | Cadeia desenhada |
|---|---|
| FastConnect (com ou sem MPLS) | MPLS → Equinix Fabric → OCI (DRG) |
| Só MPLS | MPLS → DRG |
| WAF | Internet → **WAF** → Internet Gateway → **Load Balancer** → firewall → cargas, com VPN → **DRG** em paralelo para administração |
| Nada | VPN → **DRG** (sem publicação) |

**A VCN é dividida em subnets, como na OCI.** O **firewall** fica na
**subnet pública** — é ele que recebe o tráfego de entrada, então precisa de
rota para o gateway — junto do Load Balancer quando houver. Aplicação, cluster
OKE e banco ficam na **subnet privada**, sem rota direta para fora. O Object
Storage aparece fora da VCN, por ser serviço regional.

**O desenho tem teto de hosts por bloco.** Para o fluxo não crescer além do
slide e cortar o que vem depois (banco, backup, legenda), cada bloco exibe no
máximo: 4 aplicações, 4 terminal services, 3 nodes OKE e 2 bancos. O excedente
vira uma linha "+ N hosts não exibidos — ver relação de hosts"; a relação
completa está sempre nos slides *hosts por função* e *hosts detalhados*. Os
tetos ficam em `LIM`, no topo do `builder.js`.

**A VPN site-to-site aparece em todos os cenários** (exceto no de MPLS +
FastConnect, onde o link privado é o caminho). Ela é sempre necessária
para administração e integração com o ambiente local, mesmo quando há tráfego
publicado ou link privado — com FastConnect, ela figura também como
contingência do link.

**Cada tipo de tráfego usa o seu gateway, como na OCI.** O **DRG** (Dynamic
Routing Gateway) encerra VPN site-to-site e FastConnect; o **Internet Gateway**
atende apenas tráfego público, então só aparece quando há publicação (WAF ou
TSPlus). Quando os dois existem, convivem lado a lado: publicação pelo IGW,
administração pelo DRG.

**A internet só entra quando há WAF.** Publicar exige proteção de borda, então
sem WAF no dimensionamento o acesso é exclusivamente por VPN IPsec/SSL e nenhum
serviço fica exposto — a nota do slide registra que publicar exigiria WAF e
Load Balancer.

**WAF e Load Balancer são nós distintos, como na OCI.** O WAF é serviço de
*edge*: fica fora do retângulo da região, filtrando antes de o tráfego chegar ao
gateway. O Load Balancer é regional e aparece dentro da VCN, distribuindo o
tráfego já filtrado entre os backends. A capacidade do LB (ex.: 100 Mbps) e os
recursos do WAF (bot management, certificado) saem do próprio JSON.

Worker nodes com nome `*-OKE-*`, `*K8S*` ou `*KUBE*` viram um grupo próprio
(**Cluster Kubernetes**) e aparecem agrupados numa subnet dedicada no desenho.
WAF/LB e OKE também geram cards no slide de serviços de implantação.

**O MPLS é implícito quando há FastConnect.** É a malha que leva as unidades
até o ponto de presença de interconexão — sem ela o FastConnect não é
alcançável, então essa estrutura é padrão para esse tipo de ambiente. Quando o
MPLS não consta no dimensionamento, o desenho o rotula como *malha já
existente* e a nota registra que é contratado à parte — premissa a validar.

**O FastConnect não é um salto do caminho.** É o serviço da OCI que entrega o
link dedicado a partir do ponto de presença, e aparece como rótulo da conexão
que sai do Equinix Fabric até a região, como no `modelo.html`.

## Arquivos

| Arquivo | Função |
|---|---|
| `server.js` | Servidor: serve os arquivos e grava as apresentações em `cenarios/` |
| `gerenciador.html` | Interface de 4 passos |
| `assets/template.json` | CSS e seções institucionais extraídas do `modelo.html`, com imagens em base64 |
| `public/favicon.ico` | Ícone do navegador — embutido como data URI no deck exportado |
| `assets/parser.js` | Normaliza o JSON de dimensionamento em hosts, grupos e totais |
| `assets/builder.js` | Monta o HTML final em leitura contínua (sidebar recolhível, slides em cartões, progresso de leitura, pílula de navegação entre slides) e as seções do ambiente |
| `modelo.html` | Apresentação de referência (Grupo Nicola) — origem do template |

## Como o JSON é interpretado

O parser lê a chave `data`. Cada item é um host (`VM`, `OraclePAAS`, `BDSQL`) ou
um serviço avulso (`SERVICOS`, como FastConnect e Outbound).

- **OCPU e RAM** — somados das chaves de cobrança (`1 OCPU - ...`,
  `1 GB RAM - ...`, `COMPUTE AMPERE A1 - ...`). Para Base Database, o pacote
  `DbaaS Standard - 1 OCPU + 16GB Ram + Licenca` = N é lido como N OCPU e
  N × 16 GB de RAM.
- **Storage** — apenas as chaves `1 GB ...` (boot, block por tier, object).
  Chaves como `BLOCK VOLUME FRA (GB)` são memória de cálculo e já estão
  consolidadas nessas; somar as duas famílias contaria o mesmo storage duas vezes.
- **Retenção e replicação por disco** — como na OCI, a política de backup e a
  réplica pertencem ao volume, não à instância: `BOOT VOLUME RETENCAO`,
  `BLOCK VOLUME N RETENCAO`, `BOOT VOLUME CROSS REGION`,
  `BLOCK VOLUME N CROSS REGION`. A tabela de hosts detalhados mostra a
  retenção ao lado de cada disco, com a marca *cross-region* nos replicados.
  Sizings antigos, com `RETENCAO` única por host, aplicam esse valor a todos os
  discos; `Nao` aparece como *Sem backup*.
- **Região de DR (FSDR)** — as linhas `<HOST>-STANDBY` (shape `N/A`) são a
  réplica do host na região de DR: storage em Lower Cost e FSDR por OCPU
  protegida, sem compute ligado. Não contam como máquinas; vão para uma tabela
  própria no slide de hosts detalhados e um card no de hosts por função.
  Havendo FSDR ou disco replicado, os slides *Full Stack Disaster Recovery* e
  *Cross Region Replication* vêm marcados no passo 3.
- **Burstable** — a base vem no nome da chave de OCPU
  (`1 OCPU - PROCESSAMENTO E6 - BURSTABLE 12,5%`). As OCPU entram na soma
  normalmente; a base (12,5% ou 50%) aparece na coluna *Burstable* dos hosts
  detalhados, e havendo alguma máquina burstable o slide *Instâncias
  burstable* vem marcado no passo 3.
- **Janela de operação** — chaves com sufixo `- 14H` indicam desligamento
  programado; o host é marcado como janela reduzida.
- **Função do host** — inferida do tipo e do nome (banco, TSPlus, aplicação,
  diretório, rede). Ajuste os padrões em `GRUPOS`, no `parser.js`, se a
  convenção de nomes do cliente for outra.

## A imagem de arquitetura

Não vem do JSON: é enviada no passo 1 e embutida como data URI, para que o HTML
exportado continue autocontido.

O slide de arquitetura tem a mesma caixa dos demais slides. Para ler detalhes,
o diagrama pode ser **ampliado em tela cheia** — passe o mouse sobre ele e
clique em *Ampliar*, ou feche com Esc.

**Prefira SVG.** Escala sem perda em qualquer tamanho e costuma pesar bem menos.
Um detalhe importante: SVG sem `width`/`height` na raiz é tratado pelo navegador
como uma imagem de 300x150 e sai embaçado ao ser esticado. O gerenciador corrige
isso no upload, derivando as dimensões do `viewBox` — nada a fazer manualmente.

Se usar PNG, exporte com pelo menos **1600px de largura**; abaixo de 1400px o
gerenciador avisa que a imagem vai perder nitidez.

Os números foram conferidos contra o `modelo.html`: Cenário 1 fecha em 17 OCPU,
293 GB de RAM, 1.842 GB de object storage, 1.736 GB high performance, 24 SPLA e
6 Endpoint.

## Instalação no servidor (Docker)

O container roda um Node próprio, na porta 8680, e **não toca no Nginx do
host** — nenhuma aplicação já publicada é afetada.

> A pasta `cenarios/` é montada como volume **gravável**: é onde ficam as
> apresentações salvas. O `deploy.sh` ajusta a permissão (UID 1000, o usuário
> `node` do container). Montada como somente-leitura, o deck é gerado mas não
> fica salvo.

```bash
# 1. enviar o projeto (do Windows, via PowerShell)
scp -r C:\OCI\page-ppt-main\* opc@SERVIDOR:/home/opc/page-ppt/

# 2. no servidor
cd /home/opc/page-ppt
chmod +x deploy.sh
./deploy.sh
```

O script confere os pré-requisitos, avisa se a porta 8680 já estiver ocupada por
outro processo, constrói a imagem, sobe o container e valida o `/healthz` e o
`template.json` antes de declarar sucesso.

Acesso: `http://IP-DO-SERVIDOR:8680/`

### Liberar a porta 8680

No OCI, além do firewall do sistema, a *Security List* (ou *NSG*) da subnet
precisa liberar a porta:

```bash
sudo firewall-cmd --permanent --add-port=8680/tcp
sudo firewall-cmd --reload
```

### Operação

| Ação | Comando |
|---|---|
| Ver logs | `docker compose logs -f` |
| Reiniciar | `docker compose restart` |
| Parar | `docker compose down` |
| Atualizar após mudar arquivos | `./deploy.sh` |
| Status | `docker ps --filter name=page-ppt` |

Os cenários em `cenarios/` são montados como volume, então adicionar ou trocar
JSONs **não exige reconstruir a imagem** — basta copiar os arquivos para a pasta.
Já mudanças no `gerenciador.html`, em `assets/` ou no `modelo.html` pedem
`./deploy.sh` para reconstruir.

## Adaptando a outros clientes

O gerenciador não pressupõe nada do Grupo Nicola — nome, textos e seções vêm do
formulário, e hosts e totais vêm do JSON. Para trocar as seções institucionais,
edite o `modelo.html` e regere o `assets/template.json` com o script de extração
descrito no histórico do projeto.
