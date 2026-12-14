// Package impl implements the reading use cases: it validates input and maps
// between HTTP DTOs and domain entities. SQL lives behind the repository contract.
package impl

import (
	"context"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/service"
)

const (
	maxBlockIDChars    = 200
	maxEventsPerBatch  = 50
	maxSecondsPerEvent = 3600

	// The same limits as the reader UI and the CHECK constraints on reading_settings.
	minFontSize, maxFontSize     = 14, 24
	minLineHeight, maxLineHeight = 1.4, 2.0
)

// The values the reader knows how to draw. Same lists as the CHECK constraints.
var (
	readerThemes  = []string{"day", "sepia", "night", "focus"}
	readerFonts   = []string{"serif", "sans", "mono"}
	readerMargins = []string{"narrow", "normal", "wide"}
	readerLayouts = []string{"pages", "scroll"}
)

// regexp.MustCompile panics on a bad pattern, so a typo is caught the moment the
// program starts. Compiling once at package level also avoids doing it per request.
var (
	// Same rule as the CHECK constraints on books.slug and chapters.slug.
	slugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	// Same rule as the CHECK constraint on reading_events.anon_id.
	anonIDPattern = regexp.MustCompile(`^[A-Za-z0-9-]{8,64}$`)
)

type ReadingServiceImpl struct{ repo repository.ReadingRepository }

// Compile-time check that the struct implements the interface.
var _ service.ReadingService = (*ReadingServiceImpl)(nil)

func NewReadingService(repo repository.ReadingRepository) *ReadingServiceImpl {
	return &ReadingServiceImpl{repo: repo}
}

func progressDTO(p entity.Progress) dto.Progress {
	return dto.Progress{
		BookSlug: p.BookSlug, BookTitle: p.BookTitle,
		ChapterSlug: p.ChapterSlug, ChapterTitle: p.ChapterTitle,
		BlockID: p.BlockID, Offset: p.Offset, Percent: p.Percent, UpdatedAt: p.UpdatedAt,
	}
}

func (s *ReadingServiceImpl) ListProgress(ctx context.Context, userID string) ([]dto.Progress, error) {
	if userID == "" {
		return nil, apperr.ErrUnauthorized
	}
	rows, err := s.repo.ListProgress(ctx, userID)
	if err != nil {
		return nil, err
	}
	// make(..., 0, n) gives an empty, non-nil slice, which JSON encodes as [] and not null.
	out := make([]dto.Progress, 0, len(rows))
	for _, row := range rows {
		out = append(out, progressDTO(row))
	}
	return out, nil
}

func (s *ReadingServiceImpl) SaveProgress(ctx context.Context, userID, bookSlug string, in dto.SaveProgressRequest) (dto.Progress, error) {
	if userID == "" {
		return dto.Progress{}, apperr.ErrUnauthorized
	}
	v := apperr.NewValidation()
	validateAnchor(v, in.ChapterSlug, in.BlockID, in.Offset)
	if in.Percent == nil || *in.Percent < 0 || *in.Percent > 100 {
		v.Add("percent", "must be a number from 0 to 100")
	}
	if err := v.Err(); err != nil {
		return dto.Progress{}, err
	}
	// A slug that breaks the slug rule cannot belong to any book or chapter.
	if !slugPattern.MatchString(bookSlug) || !slugPattern.MatchString(in.ChapterSlug) {
		return dto.Progress{}, apperr.ErrNotFound
	}
	// Reading access tiers are deliberately not checked: a position reveals no content.
	saved, err := s.repo.SaveProgress(ctx, repository.SaveProgressParams{
		UserID: userID, BookSlug: bookSlug, ChapterSlug: in.ChapterSlug,
		BlockID: in.BlockID, Offset: int32(*in.Offset), Percent: *in.Percent,
	})
	if err != nil {
		return dto.Progress{}, err
	}
	return progressDTO(saved), nil
}

// validateAnchor checks the three fields that a reading position and a bookmark
// share. v is a pointer, so the problems added here are seen by the caller.
func validateAnchor(v *apperr.Validation, chapterSlug, blockID string, offset *int64) {
	if chapterSlug == "" {
		v.Add("chapterSlug", "is required")
	}
	// len(s) counts bytes; RuneCountInString counts characters, like length() in PostgreSQL.
	if n := utf8.RuneCountInString(blockID); n < 1 || n > maxBlockIDChars || strings.ContainsFunc(blockID, unicode.IsControl) {
		v.Add("blockId", "must be 1 to 200 characters, without control characters")
	}
	if offset == nil || *offset < 0 || *offset > math.MaxInt32 {
		v.Add("offset", "must be a whole number from 0 to 2147483647")
	}
}

func bookmarkDTO(b entity.Bookmark) dto.Bookmark {
	return dto.Bookmark{
		BookSlug: b.BookSlug, ChapterSlug: b.ChapterSlug, ChapterTitle: b.ChapterTitle,
		BlockID: b.BlockID, Offset: b.Offset, UpdatedAt: b.UpdatedAt,
	}
}

func (s *ReadingServiceImpl) GetBookmark(ctx context.Context, userID, bookSlug string) (dto.Bookmark, bool, error) {
	if userID == "" {
		return dto.Bookmark{}, false, apperr.ErrUnauthorized
	}
	// A slug that breaks the slug rule cannot belong to any book.
	if !slugPattern.MatchString(bookSlug) {
		return dto.Bookmark{}, false, apperr.ErrNotFound
	}
	bookmark, found, err := s.repo.GetBookmark(ctx, userID, bookSlug)
	if err != nil || !found {
		return dto.Bookmark{}, false, err
	}
	return bookmarkDTO(bookmark), true, nil
}

func (s *ReadingServiceImpl) SaveBookmark(ctx context.Context, userID, bookSlug string, in dto.SaveBookmarkRequest) (dto.Bookmark, error) {
	if userID == "" {
		return dto.Bookmark{}, apperr.ErrUnauthorized
	}
	v := apperr.NewValidation()
	validateAnchor(v, in.ChapterSlug, in.BlockID, in.Offset)
	if err := v.Err(); err != nil {
		return dto.Bookmark{}, err
	}
	if !slugPattern.MatchString(bookSlug) || !slugPattern.MatchString(in.ChapterSlug) {
		return dto.Bookmark{}, apperr.ErrNotFound
	}
	// As with progress, reading access tiers are not checked: an anchor reveals no content.
	saved, err := s.repo.SaveBookmark(ctx, repository.SaveBookmarkParams{
		UserID: userID, BookSlug: bookSlug, ChapterSlug: in.ChapterSlug,
		BlockID: in.BlockID, Offset: int32(*in.Offset),
	})
	if err != nil {
		return dto.Bookmark{}, err
	}
	return bookmarkDTO(saved), nil
}

func (s *ReadingServiceImpl) DeleteBookmark(ctx context.Context, userID, bookSlug string) error {
	if userID == "" {
		return apperr.ErrUnauthorized
	}
	if !slugPattern.MatchString(bookSlug) {
		return apperr.ErrNotFound
	}
	return s.repo.DeleteBookmark(ctx, userID, bookSlug)
}

func settingsDTO(e entity.Settings) dto.Settings {
	return dto.Settings{
		Theme: e.Theme, Font: e.Font, FontSize: e.FontSize, LineHeight: e.LineHeight,
		Margins: e.Margins, Layout: e.Layout, UpdatedAt: e.UpdatedAt,
	}
}

func (s *ReadingServiceImpl) GetSettings(ctx context.Context, userID string) (dto.Settings, bool, error) {
	if userID == "" {
		return dto.Settings{}, false, apperr.ErrUnauthorized
	}
	settings, found, err := s.repo.GetSettings(ctx, userID)
	if err != nil || !found {
		return dto.Settings{}, false, err
	}
	return settingsDTO(settings), true, nil
}

func (s *ReadingServiceImpl) SaveSettings(ctx context.Context, userID string, in dto.SaveSettingsRequest) (dto.Settings, error) {
	if userID == "" {
		return dto.Settings{}, apperr.ErrUnauthorized
	}
	v := apperr.NewValidation()
	// choice reports a value that is not in the allowed list. It is a closure: a
	// small function defined inside SaveSettings that can use v directly.
	choice := func(field, value string, allowed []string) {
		if !slices.Contains(allowed, value) {
			v.Add(field, "must be one of: "+strings.Join(allowed, ", "))
		}
	}
	choice("theme", in.Theme, readerThemes)
	choice("font", in.Font, readerFonts)
	choice("margins", in.Margins, readerMargins)
	choice("layout", in.Layout, readerLayouts)
	if in.FontSize == nil || *in.FontSize < minFontSize || *in.FontSize > maxFontSize {
		v.Add("fontSize", fmt.Sprintf("must be a whole number from %d to %d", minFontSize, maxFontSize))
	}
	// A comparison with NaN is always false, so NaN needs its own check. (JSON has
	// no NaN, but the service must not depend on who calls it.)
	if in.LineHeight == nil || math.IsNaN(*in.LineHeight) || *in.LineHeight < minLineHeight || *in.LineHeight > maxLineHeight {
		v.Add("lineHeight", fmt.Sprintf("must be a number from %.1f to %.1f", minLineHeight, maxLineHeight))
	}
	if err := v.Err(); err != nil {
		return dto.Settings{}, err
	}
	saved, err := s.repo.SaveSettings(ctx, userID, entity.Settings{
		Theme: in.Theme, Font: in.Font, FontSize: int32(*in.FontSize),
		// Keep two decimals, the precision of the numeric(3,2) column, so the value
		// returned now is the value a later GET returns.
		LineHeight: math.Round(*in.LineHeight*100) / 100,
		Margins:    in.Margins, Layout: in.Layout,
	})
	if err != nil {
		return dto.Settings{}, err
	}
	return settingsDTO(saved), nil
}

func (s *ReadingServiceImpl) RecordEvents(ctx context.Context, userID string, in dto.EventBatch) error {
	v := apperr.NewValidation()
	if !anonIDPattern.MatchString(in.AnonID) {
		v.Add("anonId", "must be 8 to 64 letters, digits or hyphens")
	}
	if len(in.Events) < 1 || len(in.Events) > maxEventsPerBatch {
		v.Add("events", "must contain 1 to 50 events")
		return v.Err() // do not walk an oversized list
	}
	batch := entity.EventBatch{UserID: userID, AnonID: in.AnonID, Events: make([]entity.Event, 0, len(in.Events))}
	for i, event := range in.Events {
		field := fmt.Sprintf("events[%d]", i)
		kind := enum.EventKind(event.Kind)
		if event.BookSlug == "" {
			v.Add(field+".bookSlug", "is required")
		}
		if !kind.Valid() {
			v.Add(field+".kind", "must be open, page or complete")
		}
		if event.Seconds < 0 || event.Seconds > maxSecondsPerEvent {
			v.Add(field+".seconds", "must be a whole number from 0 to 3600")
		}
		// A slug that breaks the slug rule cannot name a published book or chapter.
		// Such an event is skipped like any other unknown slug, not reported.
		if !slugPattern.MatchString(event.BookSlug) || (event.ChapterSlug != "" && !slugPattern.MatchString(event.ChapterSlug)) {
			continue
		}
		batch.Events = append(batch.Events, entity.Event{
			BookSlug: event.BookSlug, ChapterSlug: event.ChapterSlug, Kind: kind, Seconds: int32(event.Seconds),
		})
	}
	// One invalid event rejects the whole batch, so nothing is stored half-way.
	if err := v.Err(); err != nil {
		return err
	}
	if len(batch.Events) == 0 {
		return nil
	}
	return s.repo.InsertEvents(ctx, batch)
}
