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

	// 检测链是否被重置（本地 Anvil 反复重启的常见场景）：
	// 若数据库里已记录的某个块 hash 与当前链不一致，说明是全新链，
	// 需要重置游标与部分状态，否则 cursor > latest 会导致索引器永不动。
	if err := i.detectChainReset(ctx); err != nil {
		return fmt.Errorf("detect chain reset: %w", err)
	}
	// 链重置后游标已被清零，重新读取
	cursor, err = i.getCursor(ctx)
	if err != nil {
		return fmt.Errorf("get cursor after reset: %w", err)
	}
	if i.cfg.StartBlock > 0 && cursor+1 < i.cfg.StartBlock {
		// 跳过不需要扫描的区块（例如合约未部署前的历史区块），
		// 直接从部署区块开始，避免长轮询追赶链头。
		if _, err := i.db.ExecContext(ctx, `UPDATE indexer_cursor SET block_number = $1 WHERE id = 1`, i.cfg.StartBlock-1); err != nil {
			return fmt.Errorf("jump cursor: %w", err)
		}
		cursor = i.cfg.StartBlock - 1
		i.logger.Info("jumped cursor to start block", "cursor", cursor, "start_block", i.cfg.StartBlock)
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
	if *cursor > latest {
		// 链被重置（本地 Anvil 反复重启的常见场景）：游标已超过当前链高度，
		// 把游标归零，从新链起始块重新扫描。
		i.logger.Warn("cursor ahead of latest block, resetting cursor", "cursor", *cursor, "latest", latest)
		if _, err := i.db.ExecContext(ctx, `UPDATE indexer_cursor SET block_number = 0 WHERE id = 1`); err != nil {
			return fmt.Errorf("reset cursor: %w", err)
		}
		*cursor = 0
		if i.cfg.StartBlock > 0 {
			*cursor = i.cfg.StartBlock - 1
		}
	}

	// 重置后仍可能没有可扫的块（例如链高度为 0），此时不应构造反向区间。
	if *cursor >= latest {
		return nil
	}

	from := *cursor + 1
	to := latest
	if i.cfg.BatchSize > 0 && to-from+1 > i.cfg.BatchSize {
		to = from + i.cfg.BatchSize - 1
	}

	// 追赶阶段（批次末尾仍离链头很远）无需逐块校验 reorg：每次检查都要为
	// 整个 reorg window 发一次 RPC，会把追赶速度拖到几十秒一批。
	if latest-to <= i.cfg.ReorgWindow {
		if err := i.checkReorg(ctx, latest); err != nil {
			return fmt.Errorf("reorg check: %w", err)
		}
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

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO blocks (chain_id, number, hash, parent_hash)
		SELECT $1, generate_series($2::bigint, $3::bigint), '', ''
		ON CONFLICT (chain_id, number) DO NOTHING
	`, i.cfg.ChainID, from, to); err != nil {
		return fmt.Errorf("insert blocks %d-%d: %w", from, to, err)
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
	var start uint64
	if latest > i.cfg.ReorgWindow {
		start = latest - i.cfg.ReorgWindow
	} else {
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
		if dbHash != "" && dbHash != chainHash.String() {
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

// detectChainReset 检测链是否被重置（本地 Anvil 反复重启的常见场景）。
// 若数据库中已记录的最早块 hash 与当前链不一致，说明是全新链，
// 需要重置游标与相关状态，否则索引器会因 cursor > latest 而永久不动。
func (i *Indexer) detectChainReset(ctx context.Context) error {
	var number uint64
	var dbHash string
	err := i.db.QueryRowContext(ctx, `SELECT number, hash FROM blocks WHERE chain_id = $1 ORDER BY number ASC LIMIT 1`, i.cfg.ChainID).Scan(&number, &dbHash)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil // 没有历史数据，无需检测
		}
		return err
	}

	chainHash, err := i.chain.BlockHash(ctx, number)
	if err != nil {
		// 链上该块已不存在（新链更短），视为重置
		i.logger.Warn("chain reset detected: block missing on chain", "block", number)
		return i.resetState(ctx)
	}

	if dbHash != "" && dbHash != chainHash.String() {
		i.logger.Warn("chain reset detected: hash mismatch", "block", number, "db_hash", dbHash, "chain_hash", chainHash.Hex())
		return i.resetState(ctx)
	}
	return nil
}

// resetState 清除与旧链相关的状态，把游标归零以便从新链起始块重新扫描。
func (i *Indexer) resetState(ctx context.Context) error {
	stmts := []struct {
		sql string
		arg interface{}
	}{
		{`DELETE FROM payments WHERE chain_id = $1`, i.cfg.ChainID},
		{`DELETE FROM batches WHERE chain_id = $1`, i.cfg.ChainID},
		{`DELETE FROM blocks WHERE chain_id = $1`, i.cfg.ChainID},
		{`UPDATE orders SET state = 'submitted', tx_hash = NULL, block_number = NULL, confirmed_at = NULL, finalized_at = NULL WHERE state IN ('confirmed', 'failed', 'finalized')`, nil},
		{`UPDATE indexer_cursor SET block_number = 0 WHERE id = 1`, nil},
	}
	for _, s := range stmts {
		if s.arg != nil {
			if _, err := i.db.ExecContext(ctx, s.sql, s.arg); err != nil {
				return err
			}
		} else {
			if _, err := i.db.ExecContext(ctx, s.sql); err != nil {
				return err
			}
		}
	}
	return nil
}
