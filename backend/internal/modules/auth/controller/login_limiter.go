package controller

import (
	"crypto/sha256"
	"fmt"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"
)

type loginBucket struct {
	limiter *rate.Limiter
	touched time.Time
}

// LoginLimiter bounds both request rate and map growth for this single API process.
type LoginLimiter struct {
	mu        sync.Mutex
	buckets   map[string]*loginBucket
	lastSweep time.Time
}

func NewLoginLimiter() *LoginLimiter { return &LoginLimiter{buckets: make(map[string]*loginBucket)} }

func (l *LoginLimiter) Allow(ip, email string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.Sub(l.lastSweep) > time.Minute {
		for key, b := range l.buckets {
			if now.Sub(b.touched) > time.Hour {
				delete(l.buckets, key)
			}
		}
		l.lastSweep = now
	}
	// Avoid storing account identifiers in the limiter.
	emailKey := fmt.Sprintf("email:%x", sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(email)))))
	allowed := true
	for _, entry := range []struct {
		key    string
		refill time.Duration
		burst  int
	}{
		{"ip:" + ip, 10 * time.Second, 20}, {emailKey, time.Minute, 5},
	} {
		bucket := l.buckets[entry.key]
		if bucket == nil {
			if len(l.buckets) >= 10000 {
				return false
			}
			bucket = &loginBucket{limiter: rate.NewLimiter(rate.Every(entry.refill), entry.burst)}
			l.buckets[entry.key] = bucket
		}
		bucket.touched = now
		if !bucket.limiter.AllowN(now, 1) {
			allowed = false
		}
	}
	return allowed
}
