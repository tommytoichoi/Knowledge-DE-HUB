package impl

import (
	"context"
	"errors"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service"
)

const (
	// dayLayout is Go's way to describe a date format: you write the reference
	// date 2 January 2006 in the format you want.
	dayLayout         = "2006-01-02"
	defaultPeriodDays = 30
	maxPeriodDays     = 366
	// topRows is the length of the "most read" and "top readers" lists.
	topRows = 10
)

type InsightsServiceImpl struct {
	warehouse repository.WarehouseRepository
	sync      service.SyncService
	// location is the reporting time zone: it decides what "today" is.
	location *time.Location
	// now is time.Now in production; tests pass a fixed clock.
	now func() time.Time
}

// Compile-time check that the struct implements the interface.
var _ service.InsightsService = (*InsightsServiceImpl)(nil)

func NewInsightsService(warehouse repository.WarehouseRepository, sync service.SyncService, location *time.Location, now func() time.Time) *InsightsServiceImpl {
	return &InsightsServiceImpl{warehouse: warehouse, sync: sync, location: location, now: now}
}

func (s *InsightsServiceImpl) Get(ctx context.Context, from, to string) (dto.InsightsResponse, error) {
	period, err := s.period(from, to)
	if err != nil {
		return dto.InsightsResponse{}, err
	}
	result, err := s.warehouse.Insights(ctx, period, topRows)
	if errors.Is(err, repository.ErrNotSynced) {
		// Nothing has been copied yet (a new installation): copy now, then answer.
		if _, err = s.sync.Run(ctx, entity.SyncIncremental); err != nil {
			return dto.InsightsResponse{}, err
		}
		result, err = s.warehouse.Insights(ctx, period, topRows)
	}
	if err != nil {
		return dto.InsightsResponse{}, err
	}
	return s.response(result), nil
}

// period checks the two days and fills in the ones that were left out.
func (s *InsightsServiceImpl) period(from, to string) (entity.Period, error) {
	v := apperr.NewValidation()
	parse := func(field, value string) (time.Time, bool) {
		if value == "" {
			return time.Time{}, false
		}
		day, err := time.Parse(dayLayout, value)
		if err != nil {
			v.Add(field, "must be a day like 2026-12-31")
			return time.Time{}, false
		}
		return day, true
	}
	first, hasFirst := parse("from", from)
	last, hasLast := parse("to", to)
	if err := v.Err(); err != nil {
		return entity.Period{}, err
	}
	if !hasLast {
		// Today in the reporting time zone, kept as a plain date.
		today := s.now().In(s.location)
		last = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	}
	if !hasFirst {
		first = last.AddDate(0, 0, -(defaultPeriodDays - 1))
	}
	if first.After(last) {
		v.Add("from", "must not be after to")
	} else if last.Sub(first) > (maxPeriodDays-1)*24*time.Hour {
		v.Add("to", "the period can be at most 366 days")
	}
	if err := v.Err(); err != nil {
		return entity.Period{}, err
	}
	return entity.Period{From: first.Format(dayLayout), To: last.Format(dayLayout)}, nil
}

// response copies the result into the JSON shape. The lists are never nil, so
// an empty one is written as [] and not as null.
func (s *InsightsServiceImpl) response(in entity.Insights) dto.InsightsResponse {
	out := dto.InsightsResponse{
		From: in.Period.From, To: in.Period.To, TimeZone: s.location.String(),
		SyncedAt: in.SyncedAt.UTC(), InSync: in.InSync,
		Summary: dto.InsightsSummary{
			ActiveReaders: in.Summary.ActiveReaders, GuestVisitors: in.Summary.GuestVisitors,
			SecondsRead: in.Summary.SecondsRead, ChaptersCompleted: in.Summary.ChaptersCompleted,
			NewSignups: in.Summary.NewSignups,
		},
		Daily:      make([]dto.InsightsDay, 0, len(in.Daily)),
		TopBooks:   make([]dto.InsightsBook, 0, len(in.TopBooks)),
		TopReaders: make([]dto.InsightsReader, 0, len(in.TopReaders)),
		Plans:      make([]dto.InsightsPlan, 0, len(in.Plans)),
	}
	for _, day := range in.Daily {
		// The two structs have the same fields in the same order, so Go lets one
		// be converted into the other.
		out.Daily = append(out.Daily, dto.InsightsDay(day))
	}
	for _, book := range in.TopBooks {
		out.TopBooks = append(out.TopBooks, dto.InsightsBook(book))
	}
	for _, person := range in.TopReaders {
		out.TopReaders = append(out.TopReaders, dto.InsightsReader(person))
	}
	for _, plan := range in.Plans {
		out.Plans = append(out.Plans, dto.InsightsPlan(plan))
	}
	return out
}
