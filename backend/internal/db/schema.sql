-- SPDX-License-Identifier: MIT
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
