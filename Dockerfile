FROM node:22-bookworm AS build

RUN corepack enable && corepack prepare pnpm@11 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

FROM node:22-bookworm-slim

RUN corepack enable && corepack prepare pnpm@11 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

COPY --from=build /app/dist ./dist
COPY src ./src
COPY tsconfig.json ./

EXPOSE 3000

CMD ["npx", "tsx", "src/main.ts"]
