# konbi-dns: the A records of a konbi stack, written at the DNS provider Stalwart already uses.
FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml ./
COPY src ./src
ENV CARGO_BUILD_JOBS=2
RUN cargo build --release
FROM gcr.io/distroless/cc-debian12
COPY --from=build /src/target/release/konbi-dns /konbi-dns
USER 65534
ENTRYPOINT ["/konbi-dns"]
