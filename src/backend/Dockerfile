FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npx nest build
ENV NODE_ENV=production
EXPOSE 8080
# ponytail: giữ devDependencies trong image (cần tsx cho seed); tách bước build/runtime khi image quá nặng.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
