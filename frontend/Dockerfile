# ── Stage 1: build & test ───────────────────────────────────────────────────
FROM node:20-alpine AS build

WORKDIR /app

# Install dependencies (npm ci requires package-lock.json)
COPY package.json package-lock.json ./
RUN npm ci

# Copy source and run the Vitest suite
COPY . .
RUN npm test

# Produce the production bundle
RUN npm run build

# ── Stage 2: serve ──────────────────────────────────────────────────────────
FROM nginx:alpine

# Replace the default nginx config with our reverse-proxy config.
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy the built SPA assets from the build stage.
COPY --from=build /app/dist /usr/share/nginx/html
