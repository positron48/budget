package redis

import (
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestWebApprovalCanOnlyBeUsedOnce(t *testing.T) {
	endpoint := os.Getenv("REDIS_TEST_URL")
	if endpoint == "" {
		t.Skip("set REDIS_TEST_URL to a disposable Redis instance")
	}
	client, err := NewClient(endpoint)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := client.Close(); err != nil {
			t.Errorf("close Redis: %v", err)
		}
	}()
	cache := NewOAuthCache(client)
	ctx := t.Context()
	token := uuid.NewString()
	defer func() {
		if err := cache.DeleteVerificationCode(ctx, token); err != nil {
			t.Errorf("delete approval: %v", err)
		}
	}()
	const approval = "test-user:123456"
	for range 2 {
		if err := cache.StoreVerificationCode(ctx, token, approval, time.Minute); err != nil {
			t.Fatalf("owner reload: %v", err)
		}
	}
	if err := cache.StoreVerificationCode(ctx, token, "other:123456", time.Minute); err == nil {
		t.Fatal("owner changed")
	}
	results := make(chan string, 2)
	for range 2 {
		go func() {
			value, err := cache.ConsumeVerificationCode(ctx, token)
			if err != nil {
				t.Errorf("consume: %v", err)
			}
			results <- value
		}()
	}
	if first, second := <-results, <-results; first+second != approval {
		t.Fatal("expected exactly one successful redemption")
	}
	if err := cache.StoreVerificationCode(ctx, token, approval, time.Minute); err == nil {
		t.Fatal("redeemed approval recreated")
	}
}
