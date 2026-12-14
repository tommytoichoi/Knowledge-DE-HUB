package enum

type AccessLevel string

const (
	AccessPreview AccessLevel = "preview"
	AccessMember  AccessLevel = "member"
	AccessPlan    AccessLevel = "plan"
)
