package entity

// Catalog is a fully parsed, validated import, independent of filesystem and SQL.
type Catalog struct{ Books []CatalogBook }
type CatalogBook struct {
	Book     Book
	Chapters []Chapter
}
type ImportOptions struct {
	Overwrite bool
	DryRun    bool
}
type ImportChange struct {
	Entity string `json:"entity"`
	Slug   string `json:"slug"`
	Action string `json:"action"`
}
type ImportReport struct {
	DryRun  bool           `json:"dryRun"`
	Changes []ImportChange `json:"changes"`
}
