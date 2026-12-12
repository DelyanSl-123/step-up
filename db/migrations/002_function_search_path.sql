-- Pin the search_path of the trigger functions (Supabase security advisor:
-- "function_search_path_mutable"). Both functions use only schema-qualified names.
alter function app.audit_log_guard() set search_path = '';
alter function app.bookings_guard() set search_path = '';
