package dto

import "time"

// Settings is the answer of GET and PUT /api/v1/me/settings.
type Settings struct {
	Theme      string    `json:"theme"`
	Font       string    `json:"font"`
	FontSize   int32     `json:"fontSize"`
	LineHeight float64   `json:"lineHeight"`
	Margins    string    `json:"margins"`
	Layout     string    `json:"layout"`
	UpdatedAt  time.Time `json:"updatedAt"` // encoded as an RFC 3339 string
}

// SaveSettingsRequest is the body of PUT /api/v1/me/settings. All six values are
// required: the reader always sends its whole set.
//
// The two numbers are pointers so that a missing field (nil) can be told apart
// from a real zero, as in SaveProgressRequest.
type SaveSettingsRequest struct {
	Theme      string   `json:"theme"`
	Font       string   `json:"font"`
	FontSize   *int64   `json:"fontSize"`
	LineHeight *float64 `json:"lineHeight"`
	Margins    string   `json:"margins"`
	Layout     string   `json:"layout"`
}
