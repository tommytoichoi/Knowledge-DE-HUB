// Package password owns password hashing; plaintext is never persisted or logged.
package password

import (
	"sync"

	"golang.org/x/crypto/bcrypt"
)

const Cost = 12

func Hash(password []byte) (string, error) {
	hash, err := bcrypt.GenerateFromPassword(password, Cost)
	return string(hash), err
}

func Matches(hash string, password []byte) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), password) == nil
}

var dummy struct {
	once sync.Once
	hash string
	err  error
}

// DummyHash makes unknown/external accounts do the same bcrypt work as local accounts.
func DummyHash() (string, error) {
	dummy.once.Do(func() { dummy.hash, dummy.err = Hash([]byte("not-an-account-password")) })
	return dummy.hash, dummy.err
}
