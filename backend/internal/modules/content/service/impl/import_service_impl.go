package impl

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
	"gopkg.in/yaml.v3"
)

type ImportServiceImpl struct{ repo repository.ImportRepository }

var _ service.ImportService = (*ImportServiceImpl)(nil)

func NewImportService(repo repository.ImportRepository) *ImportServiceImpl {
	return &ImportServiceImpl{repo: repo}
}
func (s *ImportServiceImpl) Import(ctx context.Context, dir string, options entity.ImportOptions) (entity.ImportReport, error) {
	catalog, err := ParseCatalog(dir)
	if err != nil {
		return entity.ImportReport{}, err
	}
	return s.repo.ImportCatalog(ctx, catalog, options)
}

type manifest struct {
	Books []manifestBook `yaml:"books"`
}
type manifestBook struct {
	Slug           string                 `yaml:"slug"`
	Title          string                 `yaml:"title"`
	Subtitle       *string                `yaml:"subtitle"`
	Eyebrow        *string                `yaml:"eyebrow"`
	CoverColor     string                 `yaml:"coverColor"`
	CoverTextColor string                 `yaml:"coverTextColor"`
	CoverImageURL  *string                `yaml:"coverImageUrl"`
	SpineWidth     int16                  `yaml:"spineWidth"`
	Height         int16                  `yaml:"height"`
	Tilt           float32                `yaml:"tilt"`
	Status         enum.PublicationStatus `yaml:"status"`
	Chapters       []manifestChapter      `yaml:"chapters"`
}
type manifestChapter struct {
	Slug  string `yaml:"slug"`
	Title string `yaml:"title"`
}
type frontmatter struct {
	Title   string                 `yaml:"title"`
	Tags    []string               `yaml:"tags"`
	Level   *enum.Level            `yaml:"level"`
	Status  enum.PublicationStatus `yaml:"status"`
	Updated string                 `yaml:"updated"`
}

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
var colorPattern = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

func decodeYAML(data []byte, out any) error {
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	if err := decoder.Decode(out); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fmt.Errorf("expected exactly one YAML document")
	}
	return nil
}
func validTitle(s string, max int) bool {
	n := utf8.RuneCountInString(s)
	return strings.TrimSpace(s) != "" && n <= max
}
func validStatus(s enum.PublicationStatus) bool {
	return s == enum.StatusDraft || s == enum.StatusPublished
}

// ParseCatalog validates every input before the repository can write anything.
// Missing files intentionally become empty, published placeholders (the reader's 'soon').
func ParseCatalog(dir string) (entity.Catalog, error) {
	data, err := os.ReadFile(filepath.Join(dir, "books.yaml"))
	if err != nil {
		return entity.Catalog{}, err
	}
	var source manifest
	if err := decodeYAML(data, &source); err != nil {
		return entity.Catalog{}, fmt.Errorf("books.yaml: %w", err)
	}
	if len(source.Books) == 0 {
		return entity.Catalog{}, fmt.Errorf("books.yaml: books must not be empty")
	}
	catalog := entity.Catalog{Books: make([]entity.CatalogBook, 0, len(source.Books))}
	books, chapters := map[string]bool{}, map[string]bool{}
	for i, b := range source.Books {
		if !slugPattern.MatchString(b.Slug) || books[b.Slug] {
			return catalog, fmt.Errorf("invalid or duplicate book slug %q", b.Slug)
		}
		books[b.Slug] = true
		if !validTitle(b.Title, 120) || !validStatus(b.Status) || !colorPattern.MatchString(b.CoverColor) || !colorPattern.MatchString(b.CoverTextColor) || b.SpineWidth < 12 || b.SpineWidth > 80 || b.Height < 240 || b.Height > 400 || math.IsNaN(float64(b.Tilt)) || math.IsInf(float64(b.Tilt), 0) || b.Tilt < -8 || b.Tilt > 8 {
			return catalog, fmt.Errorf("book %q: invalid title, status or cover settings", b.Slug)
		}
		if b.CoverImageURL != nil {
			u, err := url.Parse(*b.CoverImageURL)
			if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
				return catalog, fmt.Errorf("book %q: coverImageUrl must be an absolute HTTP(S) URL", b.Slug)
			}
		}
		book := entity.CatalogBook{Book: entity.Book{PreviewRatio: 1.0 / 3.0, Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageURL: b.CoverImageURL, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt, Position: int32(i), Status: b.Status}}
		for j, c := range b.Chapters {
			if !slugPattern.MatchString(c.Slug) || chapters[c.Slug] || !validTitle(c.Title, 160) {
				return catalog, fmt.Errorf("invalid or duplicate chapter %q", c.Slug)
			}
			chapters[c.Slug] = true
			chapter := entity.Chapter{AccessLevel: enum.AccessMember, Slug: c.Slug, Title: c.Title, Tags: []string{}, Position: int32(j), Status: enum.StatusPublished}
			raw, err := os.ReadFile(filepath.Join(dir, c.Slug+".md"))
			if err != nil && !os.IsNotExist(err) {
				return catalog, err
			}
			if err == nil {
				raw = bytes.ReplaceAll(raw, []byte("\r\n"), []byte("\n"))
				if !utf8.Valid(raw) || !bytes.HasPrefix(raw, []byte("---\n")) {
					return catalog, fmt.Errorf("%s.md: expected UTF-8 Markdown with frontmatter", c.Slug)
				}
				meta, body, ok := strings.Cut(string(raw[4:]), "\n---\n")
				if !ok {
					return catalog, fmt.Errorf("%s.md: unclosed frontmatter", c.Slug)
				}
				var fm frontmatter
				if err := decodeYAML([]byte(meta), &fm); err != nil {
					return catalog, fmt.Errorf("%s.md: %w", c.Slug, err)
				}
				if !validTitle(fm.Title, 160) || !validStatus(fm.Status) {
					return catalog, fmt.Errorf("%s.md: title and valid status are required", c.Slug)
				}
				if fm.Level != nil && *fm.Level != enum.LevelBeginner && *fm.Level != enum.LevelIntermediate && *fm.Level != enum.LevelAdvanced {
					return catalog, fmt.Errorf("%s.md: invalid level", c.Slug)
				}
				if fm.Updated != "" {
					if _, err := time.Parse(time.DateOnly, fm.Updated); err != nil {
						return catalog, fmt.Errorf("%s.md: updated must be YYYY-MM-DD", c.Slug)
					}
				}
				chapter.Title = fm.Title
				chapter.Level = fm.Level
				chapter.Status = fm.Status
				chapter.BodyMD = body
				if fm.Tags != nil {
					chapter.Tags = fm.Tags
				}
			}
			book.Chapters = append(book.Chapters, chapter)
		}
		catalog.Books = append(catalog.Books, book)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return catalog, err
	}
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".md") && !strings.EqualFold(entry.Name(), "README.md") && !chapters[strings.TrimSuffix(entry.Name(), ".md")] {
			return catalog, fmt.Errorf("%s: Markdown is not assigned to a book in books.yaml", entry.Name())
		}
	}
	return catalog, nil
}
