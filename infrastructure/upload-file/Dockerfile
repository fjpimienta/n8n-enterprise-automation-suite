FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY app .

# /app/uploads is a bind mount; the host directory must be owned by uid 1000 (node)
RUN mkdir -p /app/uploads && chown node:node /app/uploads

EXPOSE 3000

USER node

CMD ["node", "server.js"]
