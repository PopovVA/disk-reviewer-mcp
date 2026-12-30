FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY ui ./ui
COPY scripts/build-server.mjs ./scripts/build-server.mjs

RUN npm run build

ENV NODE_ENV=production
ENTRYPOINT ["node", "dist/index.js"]
