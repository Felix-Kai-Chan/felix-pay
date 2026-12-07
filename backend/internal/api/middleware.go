// SPDX-License-Identifier: MIT
// Package api 中间件：请求 ID 注入与速率限制。
package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

type ctxKey int

const (
	requestIDKey ctxKey = iota
	loggerKey
)

// requestIDMiddleware 为每个请求生成 request_id，写入响应头 X-Request-ID
// 并将带 request_id 的 slog.Logger 存入上下文，供 handler 结构化日志使用。
func requestIDMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rid := newRequestID()
		ctx := context.WithValue(r.Context(), requestIDKey, rid)
		ctx = context.WithValue(ctx, loggerKey, slog.Default().With(slog.String("request_id", rid)))
		r = r.WithContext(ctx)
		w.Header().Set("X-Request-ID", rid)
		next.ServeHTTP(w, r)
	})
}

func newRequestID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// ipWindow 固定窗口计数器。
type ipWindow struct {
	count int
	reset time.Time
}

var (
	limitMu  sync.Mutex
	limitMap = make(map[string]*ipWindow)
)

// rateLimitMiddleware 按客户端 IP 做固定窗口限流，默认每分钟 60 请求。
func rateLimitMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip := clientIP(r)
		now := time.Now()

		limitMu.Lock()
		wnd, ok := limitMap[ip]
		if !ok || now.After(wnd.reset) {
			wnd = &ipWindow{count: 0, reset: now.Add(time.Minute)}
			limitMap[ip] = wnd
		}
		wnd.count++
		limitMu.Unlock()

		if wnd.count > 60 {
			w.Header().Set("X-Request-ID", getRequestID(r))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	return r.RemoteAddr
}

func getRequestID(r *http.Request) string {
	if rid, ok := r.Context().Value(requestIDKey).(string); ok {
		return rid
	}
	return ""
}

func getLogger(r *http.Request) *slog.Logger {
	if l, ok := r.Context().Value(loggerKey).(*slog.Logger); ok {
		return l
	}
	return slog.Default()
}
