package impl

import (
	"bytes"
	"math"
	"strings"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// Record the opening line while CommonMark parses the block. Fenced code's regular
// AST Lines excludes its fence, so relying on Lines alone would cut a fence in half.
type positionedBlockParser struct{ parser.BlockParser }

func (p positionedBlockParser) Open(parent ast.Node, reader text.Reader, pc parser.Context) (ast.Node, parser.State) {
	_, position := reader.Position()
	node, state := p.BlockParser.Open(parent, reader, pc)
	if node != nil {
		node.SetAttributeString("preview-source-start", position.Start)
	}
	return node, state
}
func previewMarkdown() goldmark.Markdown {
	blocks := parser.DefaultBlockParsers()
	for i, item := range blocks {
		blocks[i] = util.Prioritized(positionedBlockParser{item.Value.(parser.BlockParser)}, item.Priority)
	}
	return goldmark.New(goldmark.WithParser(parser.NewParser(parser.WithBlockParsers(blocks...), parser.WithInlineParsers(parser.DefaultInlineParsers()...), parser.WithParagraphTransformers(parser.DefaultParagraphTransformers()...))), goldmark.WithExtensions(extension.GFM))
}
func firstBlockOffset(node ast.Node, source []byte) int {
	if v, ok := node.AttributeString("preview-source-start"); ok {
		if start, ok := v.(int); ok {
			return start
		}
	}
	// GFM's table transformer replaces a paragraph node; its cells retain source lines.
	minimum := len(source)
	_ = ast.Walk(node, func(child ast.Node, entering bool) (ast.WalkStatus, error) {
		if entering && child.Type() == ast.TypeBlock && child.Lines().Len() > 0 {
			at := child.Lines().At(0).Start
			if at < minimum {
				minimum = at
			}
		}
		return ast.WalkContinue, nil
	})
	return minimum
}

// Source offsets are complete top-level blocks, including list/blockquote contents,
// fenced/indented code, HTML and GFM tables. No text/reference definitions past the
// cut are appended to the response. Word counts intentionally match editor Markdown
// whitespace counts rather than attempting a language-specific tokenization.
func markdownBlockEnds(body string) []int {
	source := []byte(body)
	root := previewMarkdown().Parser().Parse(text.NewReader(source))
	ends := []int{}
	for node := root.FirstChild(); node != nil; node = node.NextSibling() {
		if next := node.NextSibling(); next != nil {
			at := firstBlockOffset(next, source)
			if at > 0 {
				at = bytes.LastIndexByte(source[:at], '\n') + 1
			}
			if at > 0 && at < len(source) {
				ends = append(ends, at)
			}
		} else {
			ends = append(ends, len(source))
		}
	}
	return ends
}
func guestBodies(chapters []entity.Chapter, ratio float64) map[string]string {
	out := make(map[string]string, len(chapters))
	total := 0
	for _, c := range chapters {
		if c.AccessLevel == enum.AccessMember {
			total += len(strings.Fields(c.BodyMD))
		}
	}
	budget := int(math.Floor(float64(total) * ratio))
	stopped := ratio <= 0
	for _, c := range chapters {
		if c.AccessLevel == enum.AccessPreview {
			out[c.Slug] = c.BodyMD
			continue
		}
		if c.AccessLevel != enum.AccessMember {
			continue
		}
		if ratio >= 1 {
			out[c.Slug] = c.BodyMD
			continue
		}
		if stopped {
			continue
		}
		accepted, previous := 0, 0
		for _, end := range markdownBlockEnds(c.BodyMD) {
			words := len(strings.Fields(c.BodyMD[previous:end]))
			if words > budget {
				stopped = true
				break
			}
			budget -= words
			accepted = end
			previous = end
		}
		out[c.Slug] = c.BodyMD[:accepted]
	}
	return out
}
