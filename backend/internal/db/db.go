// SPDX-License-Identifier: MIT
// Package db 封装 PostgreSQL 连接、嵌入式迁移与索引器 advisory lock。
package db

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"strings"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// schemaDDL 是数据库初始化语句，与 internal/db/schema.sql 保持一致。
const schemaDDL = `
-- 索引器游标：单行，单写者，记录已推进到的最高区块
CREATE TABLE IF NOT EXISTS indexer_cursor (
    id           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    chain_id     BIGINT NOT NULL,
    block_number BIGINT NOT NULL DEFAULT 0,
    block_hash   TEXT   NOT NULL DEFAULT ''
);

-- 区块：用于 reorg 检测，记录每个区块的 hash 与父 hash
CREATE TABLE IF NOT EXISTS blocks (
    chain_id    BIGINT NOT NULL,
    number      BIGINT NOT NULL,
    hash        TEXT   NOT NULL,
    parent_hash TEXT   NOT NULL,
    PRIMARY KEY (chain_id, number)
);

-- 支付事件：幂等沉降表，重放天然安全
CREATE TABLE IF NOT EXISTS payments (
    chain_id        BIGINT NOT NULL,
    tx_hash         TEXT   NOT NULL,
    log_index       INT    NOT NULL,
    payment_id      TEXT   NOT NULL,
    invoice_id      TEXT   NOT NULL,
    payer           TEXT   NOT NULL,
    merchant        TEXT   NOT NULL,
    value           NUMERIC(78,0) NOT NULL,
    status          TEXT   NOT NULL CHECK (status IN ('settled','failed')),
    reason          TEXT,
    block_number    BIGINT NOT NULL,
    block_timestamp TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (chain_id, tx_hash, log_index)
);

-- 批次：一次 payBatch 的汇总单元
CREATE TABLE IF NOT EXISTS batches (
    chain_id     BIGINT NOT NULL,
    batch_id     TEXT   NOT NULL,
    tx_hash      TEXT   NOT NULL,
    total        INT    NOT NULL,
    succeeded    INT    NOT NULL,
    block_number BIGINT NOT NULL,
    PRIMARY KEY (chain_id, batch_id)
);

-- 订单：状态机
CREATE TABLE IF NOT EXISTS orders (
    payment_id   TEXT PRIMARY KEY,
    state        TEXT NOT NULL DEFAULT 'submitted'
                 CHECK (state IN ('submitted','confirmed','finalized','failed')),
    batch_id     TEXT,
    tx_hash      TEXT,
    block_number BIGINT,
    confirmed_at TIMESTAMPTZ,
    finalized_at TIMESTAMPTZ
);
`
const advisoryLockKey int64 = 0x46656C6978506179 // "FelixPay"

type DB struct {
	*sql.DB
	logger *slog.Logger
}

// Open 打开连接池并做一次 Ping 验证。
func Open(logger *slog.Logger, dsn string) (*DB, error) {
	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	sqlDB.SetMaxOpenConns(10)
	sqlDB.SetMaxIdleConns(5)
	sqlDB.SetConnMaxLifetime(0)

	if err := sqlDB.PingContext(context.Background()); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	return &DB{DB: sqlDB, logger: logger}, nil
}

// Migrate 执行嵌入的 schema.sql，语句之间用分号分隔。
func (d *DB) Migrate(ctx context.Context) error {
	for i, stmt := range splitDDL(schemaDDL) {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		if _, err := d.ExecContext(ctx, stmt); err != nil {
			return fmt.Errorf("migration statement %d failed: %w", i+1, err)
		}
	}
	return nil
}

// splitDDL 把多条 DDL 按分号拆开，忽略字符串内的分号。
func splitDDL(ddl string) []string {
	var stmts []string
	var current strings.Builder

	inString := false
	stringChar := byte(0)

	for i := 0; i < len(ddl); i++ {
		ch := ddl[i]

		if inString {
			current.WriteByte(ch)
			if ch == stringChar && (i == 0 || ddl[i-1] != '\\') {
				inString = false
			}
			continue
		}

		if ch == '\'' || ch == '"' {
			inString = true
			stringChar = ch
			current.WriteByte(ch)
			continue
		}

		if ch == ';' {
			stmts = append(stmts, current.String())
			current.Reset()
			continue
		}

		current.WriteByte(ch)
	}

	if current.Len() > 0 {
		stmts = append(stmts, current.String())
	}

	return stmts
}

// TryAdvisoryLock 尝试获取索引器独占锁，失败返回 false（另一个实例已持有）。
func (d *DB) TryAdvisoryLock(ctx context.Context) (bool, error) {
	var acquired bool
	err := d.QueryRowContext(ctx, "SELECT pg_try_advisory_lock($1)", advisoryLockKey).Scan(&acquired)
	if err != nil {
		return false, fmt.Errorf("try advisory lock: %w", err)
	}
	return acquired, nil
}

// ReleaseAdvisoryLock 释放 advisory lock。
func (d *DB) ReleaseAdvisoryLock(ctx context.Context) (bool, error) {
	var released bool
	err := d.QueryRowContext(ctx, "SELECT pg_advisory_unlock($1)", advisoryLockKey).Scan(&released)
	if err != nil {
		return false, fmt.Errorf("release advisory lock: %w", err)
	}
	return released, nil
}
