FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
COPY prisma.config.ts ./
ARG DATABASE_URL=postgresql://fleetmind:build-only@localhost:5432/fleetmind
ENV DATABASE_URL=${DATABASE_URL}
RUN npm run db:generate
COPY src ./src

FROM node:22-alpine
ENV NODE_ENV=development PORT=5000 HOST=0.0.0.0
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package*.json ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./
COPY --from=build /app/generated ./generated
COPY --from=build /app/src ./src
EXPOSE 5000
CMD ["npm", "start"]
