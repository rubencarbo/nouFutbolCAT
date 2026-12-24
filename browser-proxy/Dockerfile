# Imagen oficial de Playwright: Chromium y todas sus dependencias de
# sistema ya instaladas — evita la instalación manual de dependencias de
# Chromium headless en una imagen base normal, que es frágil y cambia
# entre versiones de Debian/Ubuntu. La versión del tag DEBE coincidir con
# la de "playwright" en package.json: si coinciden, el navegador que trae
# la imagen ya sirve y "npm ci" no vuelve a descargar nada de más.
FROM mcr.microsoft.com/playwright:v1.49.1-jammy

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY server.js ./

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "server.js"]
