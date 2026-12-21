FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /usr/src/app

# Copy package manifests before installing dependencies
COPY package.json package-lock.json ./

RUN npm ci --omit=dev && npm cache clean --force

# Application code is baked into the image (no bind mounts): rebuild to deploy changes
COPY . .

EXPOSE 4000

# Run as the unprivileged user that ships with the official Node image (uid 1000)
USER node

CMD ["node", "index.js"]
