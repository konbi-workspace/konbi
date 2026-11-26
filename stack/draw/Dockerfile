# konbi draw: Excalidraw for embedding in Drive. Built from npm, served as static files.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build && cp -r node_modules/@excalidraw/excalidraw/dist/prod/fonts dist/fonts

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
