# PocketBase (MIT), the release's binary checked against its published sum, with konbi's hooks.
FROM alpine:3.22 AS fetch
ARG PB=0.40.6
RUN wget -qO /pb.zip https://github.com/pocketbase/pocketbase/releases/download/v${PB}/pocketbase_${PB}_linux_amd64.zip \
 && echo "0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f  /pb.zip" | sha256sum -c - \
 && unzip /pb.zip pocketbase -d /out

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata && mkdir /pb_data && chown 65534 /pb_data
COPY --from=fetch /out/pocketbase /usr/local/bin/pocketbase
COPY pb_hooks /pb_hooks
COPY pb_migrations /pb_migrations
USER 65534
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO /dev/null http://127.0.0.1:8090/api/health
CMD ["pocketbase", "serve", "--http=0.0.0.0:8090", "--dir=/pb_data", "--hooksDir=/pb_hooks", "--migrationsDir=/pb_migrations", "--automigrate=false"]
