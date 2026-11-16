FROM node:24-alpine

WORKDIR /workspace
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci
COPY . .
RUN npm run db:generate

EXPOSE 3000
CMD ["sh", "-c", "npm run db:deploy && npm run dev:backend"]
