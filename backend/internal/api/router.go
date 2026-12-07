// SPDX-License-Identifier: MIT
package api

import "net/http"

// Router 返回 API 路由分发器，已包含请求 ID 注入与速率限制中间件。
func Router(h *Handlers) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/orders", h.CreateOrder)
	mux.HandleFunc("GET /api/v1/orders/", h.GetOrder)
	mux.HandleFunc("GET /api/v1/batches/", h.GetBatch)
	mux.HandleFunc("GET /api/v1/export/payments", h.ExportPayments)

	return rateLimitMiddleware(requestIDMiddleware(mux))
}
