# RF-007: Worker Registration

## Requirement
Boss must be able to register and manage workers.

## Acceptance Criteria
- Create worker with name, 4-digit PIN, phone
- Up to 3 active workers per boss
- Change a worker's PIN; the old one stops working
- PINs are not shown in the list, only on request on the worker's page
- Profile photo upload during registration
- Worker profile stored in Supabase (profiles table)
- Auth user created via Edge Function
- Activate/deactivate workers; deactivating asks for confirmation and ends the schedule
- Agreed schedule per worker: weekdays, times, lunch and late tolerance, with a start date
- Justify an absence with date and reason

## Priority
Must-have
