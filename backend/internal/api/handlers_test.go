// SPDX-License-Identifier: MIT
package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"felix-pay/backend/internal/db"
	"github.com/ethereum/go-ethereum/common"
	"log/slog"
)

func apiTestDB(t *testing.T) *db.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	d, err := db.Open(slog.New(slog.NewTextHandler(io.Discard, nil)), dsn)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { d.Close() })
	if err := d.Migrate(context.Background()); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	SetContractAddr("0x1234567890123456789012345678901234567890")
	return d
}

func TestCreateOrderAndGetOrder(t *testing.T) {
	d := apiTestDB(t)
	h := NewHandlers(d, slog.New(slog.NewTextHandler(io.Discard, nil)))

	body := strings.NewReader(`{"merchant":"0x1234567890123456789012345678901234567890","amount":"1000000","invoiceId":"0xabcdef0123456789012345678901234567890abcdef012345678901234567890ab","validAfter":"1700000000","validBefore":"1700003600"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/orders", body)
	req.Header.Set("Content-Type", "application/json")
	rr := httptest.NewRecorder()
	h.CreateOrder(rr, req)
	if rr.Code != http.StatusCreated {
		t.Fatalf("create order: expected 201, got %d: %s", rr.Code, rr.Body.String())
	}
	var resp map[string]interface{}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("parse response: %v", err)
	}
	paymentId := resp["paymentId"].(string)
	nonce := resp["nonce"].(string)
	if paymentId == "" || nonce == "" {
		t.Fatalf("missing fields: %+v", resp)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/orders/"+paymentId, nil)
	rr2 := httptest.NewRecorder()
	h.GetOrder(rr2, req2)
	if rr2.Code != http.StatusOK {
		t.Fatalf("get order: expected 200, got %d: %s", rr2.Code, rr2.Body.String())
	}
	var resp2 map[string]interface{}
	if err := json.Unmarshal(rr2.Body.Bytes(), &resp2); err != nil {
		t.Fatalf("parse response: %v", err)
	}
	if resp2["state"] != "submitted" {
		t.Fatalf("expected submitted, got %s", resp2["state"])
	}

	req3 := httptest.NewRequest(http.MethodGet, "/api/v1/orders/0x0000000000000000000000000000000000000000000000000000000000000000", nil)
	rr3 := httptest.NewRecorder()
	h.GetOrder(rr3, req3)
	if rr3.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing order, got %d", rr3.Code)
	}

	_ = common.HexToAddress
}

func TestExportPayments(t *testing.T) {
	d := apiTestDB(t)
	h := NewHandlers(d, slog.New(slog.NewTextHandler(io.Discard, nil)))

	req := httptest.NewRequest(http.MethodGet, "/api/v1/export/payments", nil)
	rr := httptest.NewRecorder()
	h.ExportPayments(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("export: expected 200, got %d", rr.Code)
	}
	body, _ := io.ReadAll(rr.Body)
	if !strings.Contains(string(body), "payment_id") {
		t.Fatalf("expected CSV header, got: %s", string(body))
	}
}

func TestGetBatchNotFound(t *testing.T) {
	d := apiTestDB(t)
	h := NewHandlers(d, slog.New(slog.NewTextHandler(io.Discard, nil)))

	req := httptest.NewRequest(http.MethodGet, "/api/v1/batches/0x0000000000000000000000000000000000000000000000000000000000000000", nil)
	rr := httptest.NewRecorder()
	h.GetBatch(rr, req)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing batch, got %d", rr.Code)
	}
}
