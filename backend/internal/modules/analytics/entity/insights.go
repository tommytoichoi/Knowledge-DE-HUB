package entity

import "time"

// Period is a range of calendar days in the reporting time zone. Both ends are
// included. Days are written like "2026-12-31".
type Period struct {
	From string
	To   string
}

// Insights is what the admin dashboard shows for one period (ANA-03).
type Insights struct {
	Period Period
	// SyncedAt is when the warehouse was last loaded from PostgreSQL.
	SyncedAt time.Time
	// InSync is false when that load found fewer rows in PostgreSQL than in the
	// warehouse: rows were deleted there, and a full sync is needed.
	InSync     bool
	Summary    Summary
	Daily      []DayStat
	TopBooks   []BookStat
	TopReaders []ReaderStat
	Plans      []PlanStat
}

// Summary holds the totals of a period.
type Summary struct {
	ActiveReaders     int64 // signed-in learners with at least one reading event
	GuestVisitors     int64 // browsers that read without signing in
	SecondsRead       int64 // reading time of learners and guests together
	ChaptersCompleted int64 // (reader, chapter) pairs: finishing a chapter twice counts once
	NewSignups        int64 // learner accounts created in the period
}

// DayStat is one day of the period. Every day is present, also a day with no activity.
type DayStat struct {
	Date              string
	ActiveReaders     int64
	SecondsRead       int64
	ChaptersCompleted int64
	NewSignups        int64
}

// BookStat is one row of the "most read books" list.
type BookStat struct {
	BookID            string
	Slug              string
	Title             string
	SecondsRead       int64
	Readers           int64 // learners and guests
	ChaptersCompleted int64
}

// ReaderStat is one row of the "top readers" list. Guests are not in it.
type ReaderStat struct {
	UserID            string
	Name              string
	SecondsRead       int64
	ChaptersCompleted int64
}

// PlanStat says how many active learners are on a plan right now.
type PlanStat struct {
	PlanCode string // "none" when a learner has no active plan
	Users    int64
}
