FROM nginx:alpine

# Replace the default nginx config with our reverse-proxy config.
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Static SPA assets will be COPY-ed here in a later story (React build stage).
# For now the html root is empty; the proxy path is what INFRA-001.1 tests.
