// SPDX-License-Identifier: MIT
// Package main 索引器入口：从 Aevum 测试网拉取 Payment 事件并落库。
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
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

	finalityDepth := envUint64("FINALITY_DEPTH", 12)
	reorgWindow := envUint64("REORG_WINDOW", 64)
	pollInterval := time.Duration(envUint64("POLL_INTERVAL_SECONDS", 5)) * time.Second

	startBlock := envUint64("START_BLOCK", 1)
	batchSize := envUint64("BATCH_SIZE", 500)

	idx := indexer.NewIndexer(d, reader, indexer.Config{
		RPCURL:        rpcURL,
		ContractAddr:  contractAddr.Hex(),
		ChainID:       actualChainID.Int64(),
		PollInterval:  pollInterval,
		ReorgWindow:   reorgWindow,
		FinalityDepth: finalityDepth,
		StartBlock:    startBlock,
		BatchSize:     batchSize,
	}, logger)
	logger.Info("indexer config", "finality_depth", finalityDepth, "reorg_window", reorgWindow, "poll_interval", pollInterval.String(), "start_block", startBlock, "batch_size", batchSize)
	logger.Info("indexer config", "finality_depth", finalityDepth, "reorg_window", reorgWindow, "poll_interval", pollInterval.String())

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if err := idx.Run(ctx); err != nil {
		logger.Error("indexer stopped", "err", err)
		os.Exit(1)
	}
	logger.Info("indexer exited")
}

// envUint64 读取无符号整型环境变量，缺失或非法时回退到默认值。
func envUint64(key string, def uint64) uint64 {
	raw := os.Getenv(key)
	if raw == "" {
		return def
	}
	v, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		return def
	}
	return v
}
