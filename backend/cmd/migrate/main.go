// SPDX-License-Identifier: MIT
package main

import (
	"context"
	"log/slog"
	"os"

	"felix-pay/backend/internal/db"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		dsn = "postgres://postgres@127.0.0.1:5432/felix_pay?sslmode=disable"
	}

	d, err := db.Open(logger, dsn)
	if err != nil {
		logger.Error("open database", "err", err)
		os.Exit(1)
	}
	defer d.Close()

	if err := d.Migrate(context.Background()); err != nil {
		logger.Error("migrate", "err", err)
		os.Exit(1)
	}

	logger.Info("migration complete")
}
