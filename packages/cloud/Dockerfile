ARG OPENHUT_IMAGE=ghcr.io/openhuthq/openhut:stable
FROM ${OPENHUT_IMAGE} AS openhut

FROM node:22.20-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=openhut /opt/openhut/packages/app/dist /opt/openhut-app
COPY src ./src
USER node
ENV NODE_ENV=production PORT=8790
EXPOSE 8790
CMD ["node", "src/server.ts"]
