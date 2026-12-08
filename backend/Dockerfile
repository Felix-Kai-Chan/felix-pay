# SPDX-License-Identifier: MIT
# 基础镜像可用 --build-arg 替换成镜像站地址，便于网络受限环境构建。
ARG GO_IMAGE=golang:1.25-alpine
ARG RUNTIME_IMAGE=alpine:3.21

FROM ${GO_IMAGE} AS builder
# 构建期可以换 Go module 代理（网络受限时用 https://goproxy.cn,direct）
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /bin/server ./cmd/server \
 && CGO_ENABLED=0 go build -o /bin/relayer ./cmd/relayer \
 && CGO_ENABLED=0 go build -o /bin/indexer ./cmd/indexer \
 && CGO_ENABLED=0 go build -o /bin/migrate ./cmd/migrate

FROM ${RUNTIME_IMAGE}
# 直接从构建阶段拷根证书，避免运行阶段依赖 apk 网络
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
WORKDIR /app
COPY --from=builder /bin/server /bin/relayer /bin/indexer /bin/migrate /bin/
# 同一个镜像跑三种角色：默认 api，relayer/indexer 通过 command 覆盖。
EXPOSE 9090
CMD ["/bin/server"]
