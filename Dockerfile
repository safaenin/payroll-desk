FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --chown=node:node src/ ./src/
COPY --chown=node:node server/ ./server/
ENV NODE_ENV=production TEAM_HOST=0.0.0.0
USER node
CMD ["node", "server/start.ts"]
