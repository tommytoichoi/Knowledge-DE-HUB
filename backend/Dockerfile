# Multi-stage build (build nhiều giai đoạn) — three targets:
#   dev      Go toolchain + air hot reload; source is mounted from your machine (compose profile "dev")
#   build    compiles the binaries
#   runtime  tiny image with only the binaries (default target; compose profile "api", production)
# No Go needed on your machine for any of them.

# ---------- dev: hot reload ----------
FROM golang:1.27-alpine AS dev
WORKDIR /src
RUN go install github.com/air-verse/air@v1.67.4
COPY go.mod go.sum ./
RUN go mod download
CMD ["air", "-c", ".air.toml"]

# ---------- build ----------
FROM golang:1.27-alpine AS build
WORKDIR /src

# Download dependencies first so Docker can cache this layer:
# it only re-runs when go.mod / go.sum change, not on every code edit.
COPY go.mod go.sum ./
RUN go mod download

COPY . .
ARG VERSION=dev
# CGO_ENABLED=0 -> fully static binaries that run on a minimal image.
# (Will need to change when DuckDB (cgo) is added — ticket ANA-02.)
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/api ./cmd/api \
 && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/migrate ./cmd/migrate \
 && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/admin ./cmd/admin \
 && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/ingest ./cmd/ingest

# ---------- runtime ----------
FROM gcr.io/distroless/static-debian12:nonroot AS runtime
COPY --from=build /out/api /api
COPY --from=build /out/migrate /migrate
COPY --from=build /out/admin /admin
COPY --from=build /out/ingest /ingest
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/api"]
