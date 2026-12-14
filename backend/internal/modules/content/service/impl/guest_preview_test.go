package impl

import (
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"strings"
	"testing"
)

func TestGuestPreviewAtomicBlocks(t *testing.T) {
	for name, block := range map[string]string{
		"fenced-code": "```sql\nSECRET code words stay together and are hidden\n```",
		"empty-fence": "```\n```",
		"table":       "| Key | Value |\n| --- | --- |\n| SECRET | private many words stay together |",
		"list":        "- SECRET private many words stay together\n- second item content",
		"quote":       "> SECRET private many words stay together\n> another quoted line",
	} {
		t.Run(name, func(t *testing.T) {
			body := "# Title\n\nAllowed words.\n\n" + block + "\n\nTAIL_SECRET words.\n"
			chapters := []entity.Chapter{{Slug: "member", AccessLevel: enum.AccessMember, BodyMD: body}}
			total := len(strings.Fields(body))
			ratio := float64(4)/float64(total) + 0.000001
			got := guestBodies(chapters, ratio)["member"]
			if strings.Contains(got, "SECRET") || strings.Contains(got, "```") || strings.Contains(got, "| Key") || !strings.Contains(got, "Allowed words.") {
				t.Fatalf("unsafe block cut: %q", got)
			}
		})
	}
}
func TestGuestPreviewTiersAndEdges(t *testing.T) {
	chapters := []entity.Chapter{
		{Slug: "public", AccessLevel: enum.AccessPreview, BodyMD: "Explicit preview is free."},
		{Slug: "paid", AccessLevel: enum.AccessPlan, BodyMD: "PLAN_SECRET no preview ever."},
		{Slug: "member", AccessLevel: enum.AccessMember, BodyMD: "A whole paragraph with too many words."},
		{Slug: "later", AccessLevel: enum.AccessMember, BodyMD: "LATER_SECRET"},
	}
	for _, ratio := range []float64{0, 0.1, 1} {
		got := guestBodies(chapters, ratio)
		if got["public"] != chapters[0].BodyMD || got["paid"] != "" {
			t.Fatal("explicit/plan policy violation")
		}
		if ratio < 1 && (got["member"] != "" || got["later"] != "") {
			t.Fatal("oversized first block should stop, not skip forward")
		}
		if ratio == 1 && got["member"] != chapters[2].BodyMD {
			t.Fatal("ratio1 should release complete member text")
		}
	}
	body := "Allowed words.\n\n[secret]: https://example.com/REFERENCE_SECRET\n\nForbidden paragraph has many more words."
	got := guestBodies([]entity.Chapter{{Slug: "member", AccessLevel: enum.AccessMember, BodyMD: body}}, 0.1)["member"]
	if strings.Contains(got, "REFERENCE_SECRET") {
		t.Fatal("definitions beyond allowed prefix were attached")
	}
}
