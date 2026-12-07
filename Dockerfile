# RDV Enterprise — Offline Cloud Run Staging/Production Container Blueprint
# NOTE: Do NOT run against demo mode in cloud environments. Provision real Firebase Auth + Firestore first.
FROM node:22-alpine AS runtime

WORKDIR /app

# Create non-root runtime user
RUN addgroup -S rdv && adduser -S rdv -G rdv

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY src ./src
COPY public ./public
COPY docs/openapi.json ./docs/openapi.json
COPY firestore.rules ./firestore.rules
COPY firestore.indexes.json ./firestore.indexes.json

ENV NODE_ENV=production
ENV PORT=8080

USER rdv
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/config').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.mjs"]
