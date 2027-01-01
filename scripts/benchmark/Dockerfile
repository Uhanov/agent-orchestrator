FROM node:22-bookworm
ARG CODEX_VERSION
RUN test -n "$CODEX_VERSION" && npm install --global "@openai/codex@$CODEX_VERSION" && git --version && codex --version
