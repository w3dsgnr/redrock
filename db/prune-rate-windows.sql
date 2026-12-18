-- Run periodically with the storage operator's maintenance role.
DELETE FROM redrock_inquiries.rate_window
WHERE expires_at <= statement_timestamp();
