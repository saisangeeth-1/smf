# Stage 1: Build React SPA with same-origin live mode (no hardcoded localhost URLs)
FROM node:22-alpine AS builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
ARG VITE_DATA_SOURCE=live
ARG VITE_API_BASE_URL=
ENV VITE_DATA_SOURCE=${VITE_DATA_SOURCE}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

# Stage 2: Serve static SPA and reverse-proxy API/WebSocket over HTTPS/WSS
FROM nginx:1.27-alpine
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx/security_headers.conf /etc/nginx/conf.d/security_headers.snippet
COPY nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/web/dist /usr/share/nginx/html
EXPOSE 80 443
HEALTHCHECK --interval=15s --timeout=5s --retries=3 --start-period=10s \
  CMD wget -q --no-check-certificate -O /dev/null https://127.0.0.1/api/health || exit 1
