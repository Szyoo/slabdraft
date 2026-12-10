FROM node:22-alpine
WORKDIR /app
COPY app.mjs index.mjs ./
RUN mkdir /data && chown node:node /data
ENV NODE_ENV=production PORT=8000 DATA_DIR=/data
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8000/healthz || exit 1
CMD ["node", "index.mjs"]
