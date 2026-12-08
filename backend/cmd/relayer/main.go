// SPDX-License-Identifier: MIT
// Package main relayer 入口：接收前端签名订单，组装 payBatch 并广播。
package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/ethclient"

	"felix-pay/backend/internal/httpx"
	"felix-pay/backend/internal/relayer"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	rpcURL := os.Getenv("RPC_URL")
	if rpcURL == "" {
		rpcURL = "http://127.0.0.1:8546"
	}
	contractAddr := common.HexToAddress(os.Getenv("CONTRACT_ADDR"))
	tUSD8AddrStr := os.Getenv("TUSD8_ADDRESS")
	tUSD8Addr := common.HexToAddress(tUSD8AddrStr)
	logger.Info("env check", "TUSD8_ADDRESS", tUSD8AddrStr, "parsed", tUSD8Addr.Hex())
	privateKeyHex := strings.TrimPrefix(os.Getenv("RELAYER_PRIVATE_KEY"), "0x")
	if privateKeyHex == "" {
		logger.Error("RELAYER_PRIVATE_KEY is required")
		os.Exit(1)
	}

	client, err := ethclient.DialContext(context.Background(), rpcURL)
	if err != nil {
		logger.Error("dial rpc", "err", err)
		os.Exit(1)
	}
	defer client.Close()

	rl, err := relayer.NewRelayer(client, privateKeyHex, contractAddr, tUSD8Addr, logger)
	if err != nil {
		logger.Error("new relayer", "err", err)
		os.Exit(1)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("/relay", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req relayer.RelayRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		resp, err := rl.Relay(r.Context(), req)
		if err != nil {
			logger.Error("relay", "err", err)
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"txHash":"` + resp.TxHash + `","status":"` + resp.Status + `"}`))
	})

	// relayer 用自己的端口变量，避免与 API 的 LISTEN_ADDR 冲突。
	// 云平台（Render/Railway）通过 PORT 注入端口，本地默认 9091。
	listenAddr := os.Getenv("RELAYER_LISTEN_ADDR")
	if listenAddr == "" {
		if port := os.Getenv("PORT"); port != "" {
			listenAddr = ":" + port
		} else {
			listenAddr = ":9091"
		}
	}

	server := &http.Server{
		Addr:         listenAddr,
		Handler:      httpx.WithCORS(mux),
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 30 * time.Second,
	}

	go func() {
		logger.Info("relayer starting", "addr", listenAddr)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("relayer stopped", "err", err)
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		logger.Error("relayer shutdown failed", "err", err)
	}
	logger.Info("relayer stopped")
}
