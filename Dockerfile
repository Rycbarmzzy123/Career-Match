# CareerMatch invite-only user test. Build:  docker compose build   Run: docker compose up -d
FROM node:24.11.1-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN npm install -g pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# AI model (pinned revision, SHA-256 checked), same-origin runtime files, then the production build.
RUN node scripts/fetch-model.mjs \
 && node scripts/prepare-parsers.mjs \
 && CAREERMATCH_BUILD_DIR=.next CAREERMATCH_FEED_MODE=licensed_public NEXT_PUBLIC_CAREERMATCH_PUBLIC_BETA=1 NEXT_PUBLIC_CAREERMATCH_LOCAL_LICENSED=0 \
    node node_modules/next/dist/bin/next build --webpack
EXPOSE 3003
CMD ["node", "scripts/test-release-start.cjs"]
