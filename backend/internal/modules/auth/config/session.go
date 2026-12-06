package config

import "time"

const CookieName = "dehub_session"
const SessionTTL = 14 * 24 * time.Hour
const CleanupInterval = time.Hour
