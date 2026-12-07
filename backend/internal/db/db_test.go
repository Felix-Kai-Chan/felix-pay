// SPDX-License-Identifier: MIT
package db

import (
	"context"
	"log/slog"
	"os"
	"testing"
)

func newTestDB(t *testing.T) (*DB, func()) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelWarn}))
	d, err := Open(logger, dsn)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	return d, func() { _ = d.Close() }
}

func TestMigrateIdempotent(t *testing.T) {
	d, cleanup := newTestDB(t)
	defer cleanup()

	ctx := context.Background()
	if err := d.Migrate(ctx); err != nil {
		t.Fatalf("first migrate: %v", err)
	}
	if err := d.Migrate(ctx); err != nil {
		t.Fatalf("second migrate must be idempotent: %v", err)
	}
}

func TestAdvisoryLockIsExclusive(t *testing.T) {
	d1, cleanup1 := newTestDB(t)
	defer cleanup1()
	d2, cleanup2 := newTestDB(t)
	defer cleanup2()

	ctx := context.Background()

	ok, err := d1.TryAdvisoryLock(ctx)
	if err != nil {
		t.Fatalf("d1 lock: %v", err)
	}
	if !ok {
		t.Fatal("d1 should acquire the lock")
	}

	ok, err = d2.TryAdvisoryLock(ctx)
	if err != nil {
		t.Fatalf("d2 lock: %v", err)
	}
	if ok {
		t.Fatal("d2 must NOT acquire the lock while d1 holds it")
	}

	if err := d1.ReleaseAdvisoryLock(ctx); err != nil {
		t.Fatalf("d1 release: %v", err)
	}

	ok, err = d2.TryAdvisoryLock(ctx)
	if err != nil {
		t.Fatalf("d2 lock after release: %v", err)
	}
	if !ok {
		t.Fatal("d2 should acquire the lock after d1 releases")
	}
	if err := d2.ReleaseAdvisoryLock(ctx); err != nil {
		t.Fatalf("d2 release: %v", err)
	}
}
