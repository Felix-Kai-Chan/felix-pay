# SPDX-License-Identifier: MIT
FROM golang:1.25-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -o /bin/server ./cmd/server

FROM alpine:3.21
WORKDIR /app
COPY --from=builder /bin/server /bin/server
EXPOSE 8080
CMD ["/bin/server"]
