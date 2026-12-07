// SPDX-License-Identifier: MIT
// Package main 后端入口：健康检查 + 支付 API。
package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"felix-pay/backend/internal/api"
	"felix-pay/backend/internal/config"
	"felix-pay/backend/internal/db"
	"felix-pay/backend/internal/httpx"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	cfg := config.Load()

	d, err := db.Open(logger, config.DatabaseURL())
	if err != nil {
		logger.Error("open db", "err", err)
		os.Exit(1)
	}
	defer d.Close()

	if err := d.Migrate(context.Background()); err != nil {
		logger.Error("migrate", "err", err)
		os.Exit(1)
	}

	if addr := os.Getenv("CONTRACT_ADDR"); addr != "" {
		api.SetContractAddr(addr)
	}

	handlers := api.NewHandlers(d, logger)
	apiMux := api.Router(handlers)

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"status":"ok"}`))
	})
	mux.Handle("/", apiMux)

	server := &http.Server{
		Addr:         cfg.ListenAddr,
		Handler:      httpx.WithCORS(mux),
		ReadTimeout:  cfg.ReadTimeout,
		WriteTimeout: cfg.WriteTimeout,
	}

	go func() {
		logger.Info("server starting", "addr", cfg.ListenAddr)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("server stopped", "err", err)
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		logger.Error("server shutdown failed", "err", err)
	}
	logger.Info("server stopped")
}
