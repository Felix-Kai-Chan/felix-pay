// SPDX-License-Identifier: MIT
// Package httpx 提供 HTTP 通用中间件。
package httpx

import (
	"net/http"
	"os"
	"strings"
)

// DefaultAllowedOrigins 是本地开发时前端常用的来源。
const DefaultAllowedOrigins = "http://localhost:3000,http://127.0.0.1:3000"

// WithCORS 允许浏览器跨域调用 API。
// 允许来源由 ALLOWED_ORIGINS 环境变量配置（逗号分隔），默认放行本地 Next.js 开发服务器。
func WithCORS(next http.Handler) http.Handler {
	allowed := parseOrigins(os.Getenv("ALLOWED_ORIGINS"))
	if len(allowed) == 0 {
		allowed = parseOrigins(DefaultAllowedOrigins)
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && originAllowed(origin, allowed) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS")
			h.Set("Access-Control-Allow-Headers", "Content-Type,Authorization")
			h.Set("Access-Control-Max-Age", "600")
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func parseOrigins(raw string) []string {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func originAllowed(origin string, allowed []string) bool {
	for _, a := range allowed {
		if a == "*" || strings.EqualFold(a, origin) {
			return true
		}
	}
	return false
}
