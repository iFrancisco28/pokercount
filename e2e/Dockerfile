# Navegadores para las pruebas (mucho más ligera que la imagen oficial de Playwright).
FROM node:22
WORKDIR /e2e
COPY package.json ./
RUN npm install --no-audit --no-fund
RUN npx playwright install --with-deps chromium firefox webkit
