# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY . .
# Browser-facing URLs are baked in at build time (the browser, not the container, calls them)
ARG VITE_API_URL=http://localhost:5249/api
ARG VITE_PIXIE_URL=/pixie
ARG VITE_CHATBOT_URL=http://localhost:7860
ARG VITE_ADVISOR_URL=http://localhost:7861
ENV VITE_API_URL=$VITE_API_URL VITE_PIXIE_URL=$VITE_PIXIE_URL VITE_CHATBOT_URL=$VITE_CHATBOT_URL VITE_ADVISOR_URL=$VITE_ADVISOR_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
