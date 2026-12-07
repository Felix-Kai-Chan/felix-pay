// SPDX-License-Identifier: MIT
package config

import (
	"os"
	"time"
)

// DefaultDSN is the canonical PostgreSQL DSN used when DATABASE_URL is not set.
// It matches docker-compose (felix:change_me_in_local_env@127.0.0.1:5433).
// 本地开发若未启动 Docker，可通过 DATABASE_URL 指向本机 Postgres（如
// postgres://postgres@127.0.0.1:5432/felix_pay?sslmode=disable）。
const DefaultDSN = "postgres://felix:change_me_in_local_env@127.0.0.1:5433/felix_pay?sslmode=disable"

// DatabaseURL 返回统一的数据库连接字符串，环境变量 DATABASE_URL 优先。
func DatabaseURL() string {
	if v := os.Getenv("DATABASE_URL"); v != "" {
		return v
	}
	return DefaultDSN
}

type Config struct {
	ListenAddr   string
	ReadTimeout  time.Duration
	WriteTimeout time.Duration
}

func Load() *Config {
	return &Config{
		ListenAddr:   getEnv("LISTEN_ADDR", ":8080"),
		ReadTimeout:  getDurationEnv("READ_TIMEOUT", 5*time.Second),
		WriteTimeout: getDurationEnv("WRITE_TIMEOUT", 10*time.Second),
	}
}

func getEnv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func getDurationEnv(key string, def time.Duration) time.Duration {
	if v := os.Getenv(key); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			return d
		}
	}
	return def
}
