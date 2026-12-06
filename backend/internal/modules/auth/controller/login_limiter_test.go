package controller

import (
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
)

func TestLoginLimiterIPAndEmail(t *testing.T) {
	limiter := NewLoginLimiter()
	for i := 0; i < 5; i++ {
		if !limiter.Allow(fmt.Sprint(i), " Reader@Example.com ") {
			t.Fatal("email blocked too early")
		}
	}
	if limiter.Allow("new-ip", "reader@example.COM") {
		t.Fatal("email limit bypassed with case/IP change")
	}
	limiter = NewLoginLimiter()
	for i := 0; i < 20; i++ {
		if !limiter.Allow("same-ip", fmt.Sprint(i)) {
			t.Fatal("IP blocked too early")
		}
	}
	if limiter.Allow("same-ip", "other-email") {
		t.Fatal("IP limit bypassed by changing email")
	}
}

func TestLoginLimiterConcurrentRequests(t *testing.T) {
	limiter := NewLoginLimiter()
	var accepted atomic.Int32
	var workers sync.WaitGroup
	for i := 0; i < 100; i++ {
		workers.Add(1)
		go func(i int) {
			defer workers.Done()
			if limiter.Allow("same-ip", fmt.Sprint(i)) {
				accepted.Add(1)
			}
		}(i)
	}
	workers.Wait()
	if accepted.Load() != 20 {
		t.Fatalf("accepted=%d want 20", accepted.Load())
	}
}
