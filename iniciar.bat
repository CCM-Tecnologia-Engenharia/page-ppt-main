@echo off
REM Sobe o servidor local e abre o gerenciador no navegador.
REM Roda sob Node porque a aplicacao salva as apresentacoes em cenarios\ —
REM um servidor apenas estatico (como o python -m http.server) serve a pagina,
REM mas nao grava: o deck e gerado e a apresentacao nao fica salva.
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo ERRO: Node.js nao encontrado. Instale em https://nodejs.org
  pause
  exit /b 1
)

set PORTA=8765
start "" http://127.0.0.1:%PORTA%/gerenciador.html
node server.js
