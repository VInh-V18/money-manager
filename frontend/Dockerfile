FROM node:22-alpine AS build

WORKDIR /app

# De trong (mac dinh): app goi /api va /socket.io cung ten mien, nginx chuyen tiep sang backend.
# Chi dat khi backend nam o ten mien khac (va phai la https, theo CSP connect-src).
ARG VITE_API_URL=
ARG VITE_BACKEND_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL

COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
