# konbi draw: the editors Drive embeds (whiteboard, PDF viewer, Markdown, spreadsheet).
# Built from npm, served as static files.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
# The spreadsheet editor reads people's files and is a young package: only the bytes that
# were reviewed and tried are built. A new version is reviewed again and these changed.
RUN cd node_modules/open-xlsx-editor/dist && printf '%s  %s\n' \
 06248db601befd932d83de670e102259c1392a26adc5ff3bff7218765d784406 open-xlsx-editor.js \
 2d6fb3f628c85d56b36d961da58bfe5f13bfa5d2baf2b51cc106aa4e58365105 open-xlsx-editor.css | sha256sum -c -
# pdf.js reads character maps, standard fonts and note pictures from files next to the page.
RUN npm run build && cp -r node_modules/@excalidraw/excalidraw/dist/prod/fonts dist/fonts \
 && cp -r node_modules/pdfjs-dist/cmaps node_modules/pdfjs-dist/standard_fonts node_modules/pdfjs-dist/web/images dist/ \
 && mkdir -p dist/licenses/open-xlsx-editor dist/licenses/carlito \
 && cp node_modules/open-xlsx-editor/LICENSE node_modules/open-xlsx-editor/THIRD-PARTY-NOTICES.md dist/licenses/open-xlsx-editor/ \
 && cp node_modules/@fontsource/carlito/LICENSE dist/licenses/carlito/ \
 && node licenses.mjs

FROM nginx:1.30.9-alpine
RUN apk upgrade --no-cache
COPY --from=build /app/dist /usr/share/nginx/html
