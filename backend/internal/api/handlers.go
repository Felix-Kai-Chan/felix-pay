// SPDX-License-Identifier: MIT
// Package api 提供 FelixPay 后端 HTTP API：建立发票、查询状态、导出对账 CSV。
package api

import (
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"crypto/rand"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net/http"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"

	"felix-pay/backend/internal/db"
)

// Handlers 聚合所有 HTTP 处理器。
type Handlers struct {
	d   *db.DB
	log *slog.Logger
}

// NewHandlers 构造 API 处理器。
func NewHandlers(d *db.DB, log *slog.Logger) *Handlers {
	return &Handlers{d: d, log: log}
}

// CreateOrder 建立一笔收款订单。
// Body: {"merchant":"0x...","amount":"1000000","invoiceId":"0x...","validAfter":"...","validBefore":"..."}
// 返回给商户的签名参数：paymentId、invoiceId、nonce、validAfter、validBefore。
func (h *Handlers) CreateOrder(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var body struct {
		Merchant    string `json:"merchant"`
		Amount      string `json:"amount"`
		InvoiceId   string `json:"invoiceId"`
		ValidAfter  string `json:"validAfter"`
		ValidBefore string `json:"validBefore"`
	}
	if err := readJSON(w, r.Body, &body); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	merchant := common.HexToAddress(body.Merchant)
	if merchant == (common.Address{}) {
		http.Error(w, "invalid merchant", http.StatusBadRequest)
		return
	}

	amount, ok := new(big.Int).SetString(body.Amount, 10)
	if !ok || amount.Sign() <= 0 {
		http.Error(w, "invalid amount", http.StatusBadRequest)
		return
	}

	now := time.Now().Unix()
	var validAfter, validBefore int64
	if body.ValidAfter != "" {
		if v, err := parseTs(body.ValidAfter); err == nil {
			validAfter = v
		} else {
			validAfter = now - 1
		}
	} else {
		validAfter = now - 1
	}
	if body.ValidBefore != "" {
		if v, err := parseTs(body.ValidBefore); err == nil {
			validBefore = v
		} else {
			validBefore = now + 24*3600
		}
	} else {
		validBefore = now + 24*3600
	}
	if validBefore <= validAfter {
		validBefore = validAfter + 24*3600
	}

	// invoiceId 由调用方提供时必须严格是 32 字节；缺省时用时间+商户+金额+随机数派生，
	// 避免同一秒内批量下单时相互碰撞。
	invoiceId := body.InvoiceId
	if invoiceId == "" {
		var entropy [8]byte
		if _, err := rand.Read(entropy[:]); err != nil {
			http.Error(w, "generate invoiceId failed", http.StatusInternalServerError)
			return
		}
		invoiceId = common.BytesToHash(crypto.Keccak256([]byte(fmt.Sprintf("%d-%s-%s-%x", now, body.Merchant, amount.String(), entropy)))).Hex()
	}
	if len(invoiceId) != 66 || !strings.HasPrefix(invoiceId, "0x") {
		http.Error(w, "invoiceId must be a 32-byte hex value", http.StatusBadRequest)
		return
	}
	invHash := common.HexToHash(invoiceId)

	// paymentId 必须包含 invoiceId：批量下单场景下 (now, merchant, amount) 可能完全相同，
	// 只用这三者派生会导致主键冲突，第二笔订单直接失败。
	paymentId := common.BytesToHash(crypto.Keccak256([]byte(fmt.Sprintf("%d-%s-%s-%s", now, body.Merchant, amount.String(), invHash.Hex()))))
	nonce := crypto.Keccak256Hash(append(common.LeftPadBytes(contractAddr.Bytes(), 32), invHash.Bytes()...))

	ctx := r.Context()
	_, err := h.d.ExecContext(ctx, `
		INSERT INTO orders (payment_id, state, invoice_id, merchant, amount, valid_after, valid_before, nonce, created_at)
		VALUES ($1, 'submitted', $2, $3, $4, $5, $6, $7, now())
	`, paymentId.Hex(), invHash.Hex(), merchant.Hex(), amount.String(), validAfter, validBefore, nonce.Hex())
	if err != nil {
		getLogger(r).Error("create order", "err", err)
		http.Error(w, "create order failed", http.StatusInternalServerError)
		return
	}

	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"paymentId":   paymentId.Hex(),
		"invoiceId":   invoiceId,
		"nonce":       nonce.Hex(),
		"validAfter":  validAfter,
		"validBefore": validBefore,
		"merchant":    merchant.Hex(),
		"amount":      amount.String(),
	})
}

// GetOrder 查询单笔订单状态。
func (h *Handlers) GetOrder(w http.ResponseWriter, r *http.Request) {
	paymentId := strings.TrimPrefix(r.URL.Path, "/api/v1/orders/")
	if paymentId == "" || paymentId == r.URL.Path {
		http.Error(w, "missing paymentId", http.StatusBadRequest)
		return
	}

	var state, invoiceID, merchant, amount, nonce string
	var validAfter, validBefore int64
	var txHash, payer, reason sql.NullString
	var blockNumber sql.NullInt64
	var confirmedAt, finalizedAt sql.NullTime
	err := h.d.QueryRowContext(r.Context(), `
		SELECT o.state, o.invoice_id, o.merchant, o.amount, o.nonce, o.valid_after, o.valid_before,
		       o.tx_hash, o.block_number, o.confirmed_at, o.finalized_at, p.payer, p.reason
		FROM orders o
		LEFT JOIN LATERAL (
			SELECT payer, reason FROM payments p
			WHERE p.payment_id = o.payment_id
			ORDER BY p.block_number DESC, p.log_index DESC
			LIMIT 1
		) p ON true
		WHERE o.payment_id = $1
	`, paymentId).Scan(&state, &invoiceID, &merchant, &amount, &nonce, &validAfter, &validBefore,
		&txHash, &blockNumber, &confirmedAt, &finalizedAt, &payer, &reason)
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "order not found", http.StatusNotFound)
			return
		}
		http.Error(w, "query failed", http.StatusInternalServerError)
		return
	}

	resp := map[string]interface{}{
		"paymentId":   paymentId,
		"invoiceId":   invoiceID,
		"state":       state,
		"merchant":    merchant,
		"amount":      amount,
		"nonce":       nonce,
		"validAfter":  validAfter,
		"validBefore": validBefore,
	}
	if txHash.Valid && txHash.String != "" {
		resp["txHash"] = txHash.String
	}
	if blockNumber.Valid {
		resp["blockNumber"] = blockNumber.Int64
	}
	if confirmedAt.Valid {
		resp["confirmedAt"] = confirmedAt.Time.Unix()
	}
	if finalizedAt.Valid {
		resp["finalizedAt"] = finalizedAt.Time.Unix()
	}
	if payer.Valid && payer.String != "" {
		resp["payer"] = payer.String
	}
	if reason.Valid && reason.String != "" {
		resp["reason"] = reason.String
	}
	writeJSON(w, http.StatusOK, resp)
}

// GetBatch 查询批次汇总。
func (h *Handlers) GetBatch(w http.ResponseWriter, r *http.Request) {
	batchId := strings.TrimPrefix(r.URL.Path, "/api/v1/batches/")
	if batchId == "" || batchId == r.URL.Path {
		http.Error(w, "missing batchId", http.StatusBadRequest)
		return
	}

	var total, succeeded int
	var txHash string
	err := h.d.QueryRowContext(r.Context(), `
		SELECT total, succeeded, tx_hash FROM batches WHERE batch_id = $1
	`, batchId).Scan(&total, &succeeded, &txHash)
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "batch not found", http.StatusNotFound)
			return
		}
		http.Error(w, "query failed", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"batchId":   batchId,
		"total":     total,
		"succeeded": succeeded,
		"txHash":    txHash,
	})
}

// ExportPayments 导出支付记录 CSV。
func (h *Handlers) ExportPayments(w http.ResponseWriter, r *http.Request) {
	batchId := r.URL.Query().Get("batchId")
	query := `SELECT payment_id, invoice_id, payer, merchant, value, status, reason, block_number, block_timestamp FROM payments`
	var args []interface{}
	if batchId != "" {
		query += ` WHERE batch_id = $1`
		args = append(args, batchId)
	}
	query += ` ORDER BY block_number DESC`

	rows, err := h.d.QueryContext(r.Context(), query, args...)
	if err != nil {
		getLogger(r).Error("export payments", "err", err)
		http.Error(w, "export failed", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	w.Header().Set("Content-Type", "text/csv")
	w.Header().Set("Content-Disposition", `attachment; filename="payments.csv"`)
	cw := csv.NewWriter(w)
	cw.Write([]string{"payment_id", "invoice_id", "payer", "merchant", "value", "status", "reason", "block_number", "block_timestamp"})
	for rows.Next() {
		var pid, inv, payer, status string
		var merchant, value, reason sql.NullString
		var blockNumber sql.NullInt64
		var blockTs sql.NullTime
		if err := rows.Scan(&pid, &inv, &payer, &merchant, &value, &status, &reason, &blockNumber, &blockTs); err != nil {
			getLogger(r).Error("scan payments", "err", err)
			http.Error(w, "scan failed", http.StatusInternalServerError)
			return
		}
		row := []string{pid, inv, payer, merchant.String, value.String, status, reason.String}
		if blockNumber.Valid {
			row = append(row, fmt.Sprintf("%d", blockNumber.Int64))
		} else {
			row = append(row, "")
		}
		if blockTs.Valid {
			row = append(row, fmt.Sprintf("%d", blockTs.Time.Unix()))
		} else {
			row = append(row, "")
		}
		if err := cw.Write(row); err != nil {
			http.Error(w, "write failed", http.StatusInternalServerError)
			return
		}
	}
	cw.Flush()
}

// parseTs 解析 Unix 时间戳字符串。
func parseTs(s string) (int64, error) {
	var v int64
	_, err := fmt.Sscanf(s, "%d", &v)
	return v, err
}

var contractAddr common.Address

// SetContractAddr 设置 Payment 合约地址（用于 nonce 派生）。
func SetContractAddr(addr string) {
	contractAddr = common.HexToAddress(addr)
}

// readJSON 读取请求体为 JSON。
func readJSON(w http.ResponseWriter, body io.Reader, v interface{}) error {
	if err := json.NewDecoder(body).Decode(v); err != nil {
		return err
	}
	return nil
}

// writeJSON 写入 JSON 响应。
func writeJSON(w http.ResponseWriter, code int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
