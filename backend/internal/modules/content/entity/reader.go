package entity

// Reader is populated by the authenticated controller, never by query/body input.
type Reader struct{ UserID string }
type ReaderEntitlement struct{ GrantsPlanContent bool }
