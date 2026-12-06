package repository

import "context"

// HealthRepository only needs reachability. The pgx pool already implements it.
type HealthRepository interface{ Ping(context.Context) error }
