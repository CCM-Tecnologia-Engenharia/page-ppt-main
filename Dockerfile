# Gerenciador de Apresentações OCI — CCM Tecnologia
#
# A aplicação era estática (Nginx). Passou a precisar gravar em `cenarios/`:
# as apresentações geradas ficam salvas no servidor para serem reabertas
# depois. Por isso agora roda sob Node — que serve os arquivos e atende a API.
# Sem dependências externas: o servidor usa só a biblioteca padrão, então não
# há `npm install` no build nem node_modules na imagem.
FROM node:22-alpine

# Fuso de São Paulo, para a data automática da capa bater com o horário local
RUN apk add --no-cache tzdata \
 && cp /usr/share/zoneinfo/America/Sao_Paulo /etc/localtime \
 && echo "America/Sao_Paulo" > /etc/timezone

WORKDIR /app

COPY server.js server.js
COPY gerenciador.html gerenciador.html
COPY assets/ assets/
COPY public/ public/
COPY modelo.html modelo.html

# os JSONs de cenário são opcionais: servem de exemplo dentro do container.
# Em produção esta pasta é um volume gravável — é onde as apresentações ficam.
COPY cenarios/ cenarios/

# O processo grava em `cenarios/`; o usuário `node` da imagem precisa ser dono.
RUN chown -R node:node /app
USER node

EXPOSE 8680

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8680/healthz || exit 1

CMD ["node", "server.js"]
