# The built web app. It copies its files into a folder that the server's Caddy serves,
# then exits (see deploy/docker-compose.prod.yml). Build from web/.
FROM node:26-slim AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM busybox:1.37
COPY --from=build /web/dist /dist
USER 1000:1000
# Assets first, index.html and the service worker last: a page loaded meanwhile still
# finds its files. Old assets stay for pages that are still open.
CMD ["sh", "-c", "cp -r /dist/assets /out/ && cp -r /dist/. /out/"]
