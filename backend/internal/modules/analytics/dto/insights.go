// Package dto holds the JSON shapes of the analytics endpoints.
package dto

import "time"

// InsightsResponse is the body of GET /api/v1/admin/insights.
type InsightsResponse struct {
	// From and To are the first and last day of the period ("2026-12-31"), both included.
	From string `json:"from"`
	To   string `json:"to"`
	// TimeZone is the zone that decides which day an event belongs to.
	TimeZone string `json:"timeZone"`
	// SyncedAt is when the numbers were last copied from the application database.
	SyncedAt time.Time `json:"syncedAt"`
	// InSync is false when rows were deleted in the application database after
	// they were copied; a full sync brings the numbers back in line.
	InSync     bool             `json:"inSync"`
	Summary    InsightsSummary  `json:"summary"`
	Daily      []InsightsDay    `json:"daily"`
	TopBooks   []InsightsBook   `json:"topBooks"`
	TopReaders []InsightsReader `json:"topReaders"`
	Plans      []InsightsPlan   `json:"plans"`
}

type InsightsSummary struct {
	ActiveReaders     int64 `json:"activeReaders"`
	GuestVisitors     int64 `json:"guestVisitors"`
	SecondsRead       int64 `json:"secondsRead"`
	ChaptersCompleted int64 `json:"chaptersCompleted"`
	NewSignups        int64 `json:"newSignups"`
}

type InsightsDay struct {
	Date              string `json:"date"`
	ActiveReaders     int64  `json:"activeReaders"`
	SecondsRead       int64  `json:"secondsRead"`
	ChaptersCompleted int64  `json:"chaptersCompleted"`
	NewSignups        int64  `json:"newSignups"`
}

type InsightsBook struct {
	BookID            string `json:"bookId"`
	Slug              string `json:"slug"`
	Title             string `json:"title"`
	SecondsRead       int64  `json:"secondsRead"`
	Readers           int64  `json:"readers"`
	ChaptersCompleted int64  `json:"chaptersCompleted"`
}

type InsightsReader struct {
	UserID            string `json:"userId"`
	Name              string `json:"name"`
	SecondsRead       int64  `json:"secondsRead"`
	ChaptersCompleted int64  `json:"chaptersCompleted"`
}

type InsightsPlan struct {
	PlanCode string `json:"planCode"`
	Users    int64  `json:"users"`
}
