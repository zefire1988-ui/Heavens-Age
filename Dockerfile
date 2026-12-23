# Heavens Age: one container serves the game client and the game server on one port.
# Database: set DATABASE_PATH to a file on a persistent disk (for example /var/data/heavens-age.db).
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/var/data/heavens-age.db HEAVENS_AGE_DATA_DIR=/var/data
WORKDIR /app
COPY package*.json ./
# vite (build) and tsx (server runtime) are dev dependencies, so include them even with NODE_ENV=production.
RUN npm ci --include=dev --no-audit --no-fund
COPY . .
RUN npm run build
EXPOSE 3000
VOLUME ["/var/data"]
CMD ["npm", "start"]
