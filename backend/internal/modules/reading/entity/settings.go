package entity

import "time"

// Settings is how one learner likes the reader to look. The browser also keeps a
// copy; this record is the one that follows the account to another browser.
type Settings struct {
	Theme      string  // day | sepia | night | focus
	Font       string  // serif | sans | mono
	FontSize   int32   // body text size in px
	LineHeight float64 // unitless, two decimals
	Margins    string  // narrow | normal | wide
	Layout     string  // pages | scroll
	UpdatedAt  time.Time
}
