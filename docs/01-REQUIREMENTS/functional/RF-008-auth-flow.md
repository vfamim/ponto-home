# RF-008: Auth Flow

## Requirement
System must support two authentication flows: boss (email/password) and worker (PIN code).

## Acceptance Criteria
- Boss: Supabase Auth email/password, JWT stored in browser
- Worker: PIN code via verify_pin() RPC
- PIN: 4-digit code, unique among active workers of every boss
- Wrong PINs are counted per origin (IP): 5 in 15 minutes block it for 15 minutes, 20 in 24 hours block it until they are a day old
- Wrong attempts older than 24 hours are discarded on the next wrong attempt
- Boss can change their own password; the recovery link opens a page to create a new one

## Priority
Must-have
