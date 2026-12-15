# Multi-stage build (build nhiều giai đoạn) — three targets:
#   dev      Go toolchain + air hot reload; source is mounted from your machine (compose profile "dev")
#   build    compiles the binaries
#   runtime  tiny image with only the binaries (default target; compose profile "api", production)
# No Go needed on your machine for any of them.

# The images are Debian-based (bookworm), not Alpine: the DuckDB driver (ticket ANA-02)
# is C++ code called through cgo. It needs a C toolchain to build and links DuckDB's
# prebuilt static library plus libstdc++. That works on Debian (glibc); Alpine (musl)
# was not tried.

# ---------- dev: hot reload ----------
FROM golang:1.27-bookworm AS dev
WORKDIR /src
RUN go install github.com/air-verse/air@v1.67.4
COPY go.mod go.sum ./
RUN go mod download
CMD ["air", "-c", ".air.toml"]

# ---------- build ----------
FROM golang:1.27-bookworm AS build
WORKDIR /src

# Download dependencies first so Docker can cache this layer:
# it only re-runs when go.mod / go.sum change, not on every code edit.
COPY go.mod go.sum ./
RUN go mod download

COPY . .
ARG VERSION=dev
# CGO_ENABLED=0 -> fully static binaries: nothing from the system is needed to run them.
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/migrate ./cmd/migrate \
 && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/admin ./cmd/admin \
 && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/ingest ./cmd/ingest
# api (dashboard numbers, ANA-03) and sync use DuckDB, so they are built with cgo and
# need the C/C++ runtime libraries at run time.
RUN CGO_ENABLED=1 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/api ./cmd/api \
 && CGO_ENABLED=1 go build -trimpath -ldflags "-s -w" -o /out/sync ./cmd/sync
# An empty folder for the analytics store; the runtime stage hands it to the non-root user.
RUN mkdir -p /out/data

# ---------- runtime ----------
# "cc" = the static image plus glibc and libstdc++, which the cgo-built binaries load.
FROM gcr.io/distroless/cc-debian12:nonroot AS runtime
COPY --from=build /out/api /api
COPY --from=build /out/migrate /migrate
COPY --from=build /out/admin /admin
COPY --from=build /out/ingest /ingest
COPY --from=build /out/sync /sync
# A named volume mounted on /data starts as a copy of this folder, owner included,
# so the non-root user can create the DuckDB file in it.
COPY --from=build --chown=nonroot:nonroot /out/data /data
ENV DUCKDB_PATH=/data/analytics.duckdb DUCKDB_EXTENSION_DIR=/data/extensions
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/api"]
