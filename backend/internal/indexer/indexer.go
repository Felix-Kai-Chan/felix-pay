// SPDX-License-Identifier: MIT
// Package indexer 逐块扫描链上 Payment 事件，幂等写入 PostgreSQL，并处理 reorg 与最终性。
package indexer

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"math/big"
	"time"

	"github.com/ethereum/go-ethereum/common"

	"felix-pay/backend/internal/chain"
	"felix-pay/backend/internal/db"
)

type Config struct {
	RPCURL        string
	ContractAddr  string
	ChainID       int64
	PollInterval  time.Duration
	ReorgWindow   uint64
	FinalityDepth uint64
	StartBlock    uint64
	BatchSize     uint64
}

// Indexer 负责从链上拉取事件并落库。
type Indexer struct {
	db     *db.DB
	chain  *chain.Reader
	cfg    Config
	logger *slog.Logger
}

func NewIndexer(d *db.DB, c *chain.Reader, cfg Config, logger *slog.Logger) *Indexer {
	return &Indexer{db: d, chain: c, cfg: cfg, logger: logger}
}

// Run 阻塞运行索引器，直到 ctx 被取消。
func (i *Indexer) Run(ctx context.Context) error {
	locked, err := i.db.TryAdvisoryLock(ctx)
	if err != nil {
		return fmt.Errorf("advisory lock: %w", err)
	}
	if !locked {
		return fmt.Errorf("another indexer instance is running")
	}
	defer i.db.ReleaseAdvisoryLock(ctx)

	if err := i.ensureNullable(ctx); err != nil {
		return fmt.Errorf("ensure nullable: %w", err)
	}

	cursor, err := i.getCursor(ctx)
	if err != nil {
		return fmt.Errorf("get cursor: %w", err)
	}
	if cursor == 0 && i.cfg.StartBlock > 0 {
		cursor = i.cfg.StartBlock - 1
	}

	i.logger.Info("indexer started", "cursor", cursor, "chain_id", i.cfg.ChainID)

	ticker := time.NewTicker(i.cfg.PollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			if err := i.tick(ctx, &cursor); err != nil {
				i.logger.Error("tick failed", "err", err)
			}
		}
	}
}

func (i *Indexer) getCursor(ctx context.Context) (uint64, error) {
	var n uint64
	err := i.db.QueryRowContext(ctx, `SELECT block_number FROM indexer_cursor WHERE id = 1`).Scan(&n)
	if err != nil {
		if err == sql.ErrNoRows {
			_, insertErr := i.db.ExecContext(ctx, `INSERT INTO indexer_cursor (id, chain_id, block_number) VALUES (1, $1, 0)`, i.cfg.ChainID)
			if insertErr != nil {
				return 0, insertErr
			}
			return 0, nil
		}
		return 0, err
	}
	return n, nil
}

func (i *Indexer) setCursor(ctx context.Context, tx *sql.Tx, n uint64) error {
	_, err := tx.ExecContext(ctx, `UPDATE indexer_cursor SET block_number = $1 WHERE id = 1`, n)
	return err
}

// ensureNullable 把失败事件需要的 nullable 列打开（幂等，已是 nullable 则忽略错误）。
func (i *Indexer) ensureNullable(ctx context.Context) error {
	_, err := i.db.ExecContext(ctx, `
		ALTER TABLE payments ALTER COLUMN merchant DROP NOT NULL;
		ALTER TABLE payments ALTER COLUMN value DROP NOT NULL;
	`)
	if err != nil {
		// 某些 PG 版本/状态下已是 nullable，忽略
		_ = err
	}
	return nil
}

func (i *Indexer) tick(ctx context.Context, cursor *uint64) error {
	latest, err := i.chain.LatestBlock(ctx)
	if err != nil {
		return fmt.Errorf("latest block: %w", err)
	}
	if *cursor >= latest {
		return nil
	}

	if err := i.checkReorg(ctx, latest); err != nil {
		return fmt.Errorf("reorg check: %w", err)
	}

	from := *cursor + 1
	to := latest
	if i.cfg.BatchSize > 0 && to-from+1 > i.cfg.BatchSize {
		to = from + i.cfg.BatchSize - 1
	}

	logs, err := i.chain.FilterLogs(ctx, from, to)
	if err != nil {
		return fmt.Errorf("filter logs: %w", err)
	}

	tx, err := i.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	for blk := from; blk <= to; blk++ {
		h, err := i.chain.BlockHash(ctx, blk)
		if err != nil {
			return fmt.Errorf("block hash %d: %w", blk, err)
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO blocks (chain_id, number, hash, parent_hash)
			VALUES ($1, $2, $3, '')
			ON CONFLICT (chain_id, number) DO UPDATE SET hash = $3
		`, i.cfg.ChainID, blk, h.String()); err != nil {
			return fmt.Errorf("insert block %d: %w", blk, err)
		}
	}

	for _, log := range logs {
		event, err := i.chain.ParseLog(log)
		if err != nil {
			i.logger.Error("parse log", "err", err, "tx", log.TxHash.Hex(), "log_index", log.Index)
			continue
		}
		if err := i.applyEvent(ctx, tx, event); err != nil {
			return fmt.Errorf("apply event %s: %w", event.Type, err)
		}
	}

	if err := i.setCursor(ctx, tx, to); err != nil {
		return fmt.Errorf("update cursor: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	*cursor = to

	if err := i.advanceFinality(ctx); err != nil {
		return fmt.Errorf("finality: %w", err)
	}

	return nil
}

func (i *Indexer) applyEvent(ctx context.Context, tx *sql.Tx, ev *chain.Event) error {
	zeroAddress := common.Address{}.Hex()
	zeroValue := big.NewInt(0).String()

	switch ev.Type {
	case chain.EventPaymentSettled:
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO payments (chain_id, tx_hash, log_index, payment_id, invoice_id, payer, merchant, value, status, block_number, block_timestamp)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'settled', $9, now())
			ON CONFLICT (chain_id, tx_hash, log_index) DO NOTHING
		`, i.cfg.ChainID, ev.TxHash.Hex(), ev.LogIndex, ev.PaymentID.Hex(), ev.InvoiceID.Hex(), ev.Payer.Hex(), ev.Merchant.Hex(), ev.Value.String(), ev.BlockNumber); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO orders (payment_id, state, tx_hash, block_number, confirmed_at)
			VALUES ($1, 'confirmed', $2, $3, now())
			ON CONFLICT (payment_id) DO UPDATE
			SET state = 'confirmed', tx_hash = $2, block_number = $3, confirmed_at = now()
			WHERE orders.state = 'submitted'
		`, ev.PaymentID.Hex(), ev.TxHash.Hex(), ev.BlockNumber)
		return err

	case chain.EventPaymentFailed:
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO payments (chain_id, tx_hash, log_index, payment_id, invoice_id, payer, merchant, value, status, reason, block_number, block_timestamp)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'failed', $9, $10, now())
			ON CONFLICT (chain_id, tx_hash, log_index) DO NOTHING
		`, i.cfg.ChainID, ev.TxHash.Hex(), ev.LogIndex, ev.PaymentID.Hex(), ev.InvoiceID.Hex(), ev.Payer.Hex(), zeroAddress, zeroValue, ev.Reason, ev.BlockNumber); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO orders (payment_id, state, tx_hash, block_number)
			VALUES ($1, 'failed', $2, $3)
			ON CONFLICT (payment_id) DO UPDATE
			SET state = 'failed', tx_hash = $2, block_number = $3
			WHERE orders.state = 'submitted'
		`, ev.PaymentID.Hex(), ev.TxHash.Hex(), ev.BlockNumber)
		return err

	case chain.EventBatchExecuted:
		_, err := tx.ExecContext(ctx, `
			INSERT INTO batches (chain_id, batch_id, tx_hash, total, succeeded, block_number)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (chain_id, batch_id) DO NOTHING
		`, i.cfg.ChainID, ev.BatchID.Hex(), ev.TxHash.Hex(), ev.Total.Int64(), ev.Succeeded.Int64(), ev.BlockNumber)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE payments SET batch_id = $1 WHERE chain_id = $2 AND tx_hash = $3`, ev.BatchID.Hex(), i.cfg.ChainID, ev.TxHash.Hex())
		return err
	default:
		return fmt.Errorf("unknown event type %s", ev.Type)
	}
}

func (i *Indexer) advanceFinality(ctx context.Context) error {
	latest, err := i.chain.LatestBlock(ctx)
	if err != nil {
		return err
	}
	if latest <= i.cfg.FinalityDepth {
		return nil
	}
	finalizedUntil := latest - i.cfg.FinalityDepth
	_, err = i.db.ExecContext(ctx, `
		UPDATE orders
		SET state = 'finalized', finalized_at = now()
		WHERE state = 'confirmed' AND block_number <= $1
	`, finalizedUntil)
	return err
}

func (i *Indexer) checkReorg(ctx context.Context, latest uint64) error {
	if i.cfg.ReorgWindow == 0 {
		return nil
	}
	start := latest - i.cfg.ReorgWindow
	if start < 1 {
		start = 1
	}
	for blk := start; blk <= latest; blk++ {
		chainHash, err := i.chain.BlockHash(ctx, blk)
		if err != nil {
			return err
		}
		var dbHash string
		err = i.db.QueryRowContext(ctx, `SELECT hash FROM blocks WHERE chain_id = $1 AND number = $2`, i.cfg.ChainID, blk).Scan(&dbHash)
		if err != nil {
			if err == sql.ErrNoRows {
				continue
			}
			return err
		}
		if dbHash != chainHash.String() {
			return i.rollback(ctx, blk)
		}
	}
	return nil
}

func (i *Indexer) rollback(ctx context.Context, fromBlock uint64) error {
	i.logger.Warn("reorg detected, rolling back", "from_block", fromBlock)
	if _, err := i.db.ExecContext(ctx, `DELETE FROM blocks WHERE chain_id = $1 AND number >= $2`, i.cfg.ChainID, fromBlock); err != nil {
		return err
	}
	if _, err := i.db.ExecContext(ctx, `DELETE FROM payments WHERE chain_id = $1 AND block_number >= $2`, i.cfg.ChainID, fromBlock); err != nil {
		return err
	}
	if _, err := i.db.ExecContext(ctx, `
		UPDATE orders
		SET state = 'submitted', tx_hash = NULL, block_number = NULL, confirmed_at = NULL
		WHERE state IN ('confirmed', 'failed') AND block_number >= $1
	`, fromBlock); err != nil {
		return err
	}
	_, err := i.db.ExecContext(ctx, `UPDATE indexer_cursor SET block_number = $1 WHERE id = 1`, fromBlock-1)
	return err
}
