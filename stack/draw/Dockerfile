# konbi draw: Excalidraw for embedding in Drive. Built from npm, served as static files.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
# pdf.js reads character maps, standard fonts and note pictures from files next to the page.
RUN npm run build && cp -r node_modules/@excalidraw/excalidraw/dist/prod/fonts dist/fonts \
 && cp -r node_modules/pdfjs-dist/cmaps node_modules/pdfjs-dist/standard_fonts node_modules/pdfjs-dist/web/images dist/

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
