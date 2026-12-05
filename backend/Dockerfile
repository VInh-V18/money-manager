FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV APP_TIMEZONE=Asia/Ho_Chi_Minh TZ=Asia/Ho_Chi_Minh

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

EXPOSE 5001
CMD ["node", "src/server.js"]
