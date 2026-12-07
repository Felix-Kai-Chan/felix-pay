// SPDX-License-Identifier: MIT
// Package main 索引器入口：从 Aevum 测试网拉取 Payment 事件并落库。
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/ethereum/go-ethereum/common"

	"felix-pay/backend/internal/chain"
	"felix-pay/backend/internal/config"
	"felix-pay/backend/internal/db"
	"felix-pay/backend/internal/indexer"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	rpcURL := os.Getenv("RPC_URL")
	if rpcURL == "" {
		rpcURL = "http://127.0.0.1:8546"
	}
	contractAddr := common.HexToAddress(os.Getenv("CONTRACT_ADDR"))
	dsn := config.DatabaseURL()

	d, err := db.Open(logger, dsn)
	if err != nil {
		logger.Error("open db", "err", err)
		os.Exit(1)
	}
	defer d.Close()

	if err := d.Migrate(context.Background()); err != nil {
		logger.Error("migrate", "err", err)
		os.Exit(1)
	}

	reader, err := chain.NewReader(rpcURL, contractAddr)
	if err != nil {
		logger.Error("new chain reader", "err", err)
		os.Exit(1)
	}

	actualChainID, err := reader.ChainID(context.Background())
	if err != nil {
		logger.Error("read chain id", "err", err)
		os.Exit(1)
	}
	logger.Info("chain id confirmed", "chain_id", actualChainID.Int64())

	idx := indexer.NewIndexer(d, reader, indexer.Config{
		RPCURL:        rpcURL,
		ContractAddr:  contractAddr.Hex(),
		ChainID:       actualChainID.Int64(),
		PollInterval:  5 * time.Second,
		ReorgWindow:   64,
		FinalityDepth: 12,
		StartBlock:    1,
		BatchSize:     100,
	}, logger)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if err := idx.Run(ctx); err != nil {
		logger.Error("indexer stopped", "err", err)
		os.Exit(1)
	}
	logger.Info("indexer exited")
}
