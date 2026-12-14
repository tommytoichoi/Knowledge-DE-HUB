-- name: ReaderEntitlement :one
SELECT u.id, COALESCE(p.grants_plan_content,false)::boolean AS grants_plan_content
FROM users u LEFT JOIN user_plans up ON up.user_id=u.id AND up.started_at<=clock_timestamp() AND (up.ends_at IS NULL OR up.ends_at>clock_timestamp())
LEFT JOIN plans p ON p.code=up.plan_code AND p.is_active
WHERE u.id=$1 AND u.is_active AND u.role='user';

-- name: AssignReaderPlan :one
INSERT INTO user_plans(user_id,plan_code)
SELECT u.id,p.code FROM users u CROSS JOIN plans p WHERE u.email=$1 AND u.role='user' AND u.is_active AND p.code=$2 AND p.is_active
ON CONFLICT(user_id) DO UPDATE SET plan_code=EXCLUDED.plan_code,started_at=clock_timestamp(),ends_at=NULL
RETURNING user_id,plan_code;
