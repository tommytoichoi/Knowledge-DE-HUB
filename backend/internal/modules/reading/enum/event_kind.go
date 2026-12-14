// Package enum names the fixed values used by the reading module.
package enum

// EventKind says what a reading event records. The database CHECK constraint on
// reading_events.kind lists the same three values.
type EventKind string

const (
	EventOpen     EventKind = "open"     // the reader opened a book or chapter
	EventPage     EventKind = "page"     // time spent reading since the previous event
	EventComplete EventKind = "complete" // the reader reached the end of a chapter
)

// Valid reports whether k is one of the known kinds. Converting a string with
// EventKind("x") never fails in Go, so input must be checked explicitly.
func (k EventKind) Valid() bool {
	switch k {
	case EventOpen, EventPage, EventComplete:
		return true
	}
	return false
}
