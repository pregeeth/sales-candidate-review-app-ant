FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production DATA_DIR=/data
RUN mkdir /data && chown node:node /data
USER node
# Mount a persistent disk at /data. It holds every application and resume.
VOLUME /data
EXPOSE 3000
CMD ["node", "src/server.ts"]
