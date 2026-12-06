package entity_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/entity"
)

func TestUserDoesNotSerializePasswordHash(t *testing.T) {
	hash := "sensitive-hash"
	encoded, err := json.Marshal(entity.User{ID: "user-id", PasswordHash: &hash})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), hash) || strings.Contains(string(encoded), "PasswordHash") {
		t.Fatalf("password hash leaked into JSON: %s", encoded)
	}
}
