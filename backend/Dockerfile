# Image backend: Node 22, chi cai thu vien production. Dung boi docker-compose.yml (service "backend").
# Khi khoi dong, server tu ket noi DB va chay migration con thieu (src/server.js).

FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
# Gio Viet Nam: job nen va moc "hom nay" tinh theo gio VN
ENV APP_TIMEZONE=Asia/Ho_Chi_Minh TZ=Asia/Ho_Chi_Minh

# Copy package.json va cai thu vien TRUOC khi copy code: sua code khong phai cai lai (dung cache cua Docker)
COPY package*.json ./
RUN npm ci --omit=dev

# Chi can thu muc src (gom ca migration); tai len luu o /app/uploads (volume trong docker-compose)
COPY src ./src

# Cong mac dinh cua backend (bien PORT)
EXPOSE 5001
CMD ["node", "src/server.js"]
