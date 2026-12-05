# Image frontend 2 buoc: (1) build ban web bang Node, (2) phuc vu file tinh bang nginx
# (nginx.conf: tra index.html cho moi duong dan, chuyen /api va /socket.io sang container backend).

FROM node:22-alpine AS build

WORKDIR /app

# De trong (mac dinh): app goi /api va /socket.io cung ten mien, nginx chuyen tiep sang backend.
# Chi dat khi backend nam o ten mien khac (va phai la https, theo CSP connect-src).
ARG VITE_API_URL=
ARG VITE_BACKEND_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL

# Cai thu vien truoc khi copy code de tan dung cache cua Docker
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Buoc 2: chi giu ban build + nginx (image nho, khong con Node / ma nguon)
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
