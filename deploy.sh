#!/usr/bin/env bash
# Instala/atualiza o Gerenciador de Apresentações OCI no servidor.
# Uso:  cd /home/opc/page-ppt && ./deploy.sh
set -euo pipefail

PORTA=8680
NOME=page-ppt
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

echo "== Gerenciador de Apresentações OCI — deploy =="
echo "   diretório: $DIR"
echo "   porta    : $PORTA"
echo

# --- 1. pré-requisitos -------------------------------------------------------
command -v docker >/dev/null || { echo "ERRO: docker não encontrado."; exit 1; }

if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  echo "ERRO: docker compose não encontrado (nem plugin, nem docker-compose)."
  exit 1
fi
echo "[1/5] docker ok  ($DC)"

# --- 2. arquivos esperados ---------------------------------------------------
faltando=()
for f in gerenciador.html assets/template.json assets/parser.js assets/builder.js \
         server.js Dockerfile docker-compose.yml; do
  [[ -f "$f" ]] || faltando+=("$f")
done
if (( ${#faltando[@]} )); then
  echo "ERRO: arquivos ausentes: ${faltando[*]}"
  exit 1
fi
echo "[2/5] arquivos ok"

# --- 2b. pasta gravável ------------------------------------------------------
# As apresentações geradas são salvas em ./cenarios. O container roda como o
# usuário `node` (UID 1000); sem permissão de escrita no host, o deck é gerado
# mas não fica salvo.
mkdir -p cenarios
if ! chown -R 1000:1000 cenarios 2>/dev/null; then
  chmod -R a+rwX cenarios 2>/dev/null || true
fi
if [[ ! -w cenarios ]]; then
  echo "AVISO: ./cenarios não está gravável — as apresentações não serão salvas."
  echo "       Corrija com:  sudo chown -R 1000:1000 $DIR/cenarios"
fi
echo "[2b/5] pasta cenarios/ gravável"

# --- 3. porta livre? ---------------------------------------------------------
# se o próprio container já usa a porta, não é conflito — vamos recriá-lo
em_uso=$(ss -ltnp 2>/dev/null | grep -c ":$PORTA " || true)
if (( em_uso > 0 )) && ! docker ps --format '{{.Names}}' | grep -qx "$NOME"; then
  echo "ERRO: a porta $PORTA já está em uso por outro processo:"
  ss -ltnp | grep ":$PORTA " || true
  exit 1
fi
echo "[3/5] porta $PORTA livre (ou já é deste container)"

# --- 4. build e subida -------------------------------------------------------
echo "[4/5] construindo a imagem e subindo o container..."
$DC up -d --build

# --- 5. verificação ----------------------------------------------------------
echo "[5/5] verificando..."
ok=0
for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:$PORTA/healthz" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done

if (( ok == 0 )); then
  echo
  echo "FALHOU: o serviço não respondeu em http://127.0.0.1:$PORTA/healthz"
  echo "Veja os logs com:  $DC logs --tail=50"
  exit 1
fi

# o template.json é o arquivo crítico: sem ele a página não carrega
tam=$(curl -fsS -o /dev/null -w '%{size_download}' "http://127.0.0.1:$PORTA/assets/template.json")
echo "     healthz ......... ok"
echo "     template.json ... ${tam} bytes"

# a API de apresentações é o que permite salvar e reabrir pelo nome do cliente
if curl -fsS "http://127.0.0.1:$PORTA/api/apresentacoes" >/dev/null 2>&1; then
  echo "     API salvas ...... ok"
else
  echo "     API salvas ...... FALHOU (as apresentações não serão salvas)"
fi

ip=$(hostname -I 2>/dev/null | awk '{print $1}')
echo
echo "== Pronto =="
echo "   Local :  http://127.0.0.1:$PORTA/"
[[ -n "${ip:-}" ]] && echo "   Rede  :  http://$ip:$PORTA/"
echo
echo "   Logs      :  $DC logs -f"
echo "   Reiniciar :  $DC restart"
echo "   Parar     :  $DC down"
