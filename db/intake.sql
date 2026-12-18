BEGIN;

CREATE SCHEMA IF NOT EXISTS redrock_inquiries;
REVOKE ALL ON SCHEMA redrock_inquiries FROM PUBLIC;

CREATE TABLE IF NOT EXISTS redrock_inquiries.inquiry (
    request_id uuid PRIMARY KEY,
    reference text NOT NULL UNIQUE CHECK (reference ~ '^RR-[0-9A-F]{24}$'),
    name text NOT NULL,
    email text NOT NULL,
    company text NOT NULL,
    message text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE IF NOT EXISTS redrock_inquiries.rate_window (
    scope text NOT NULL CHECK (scope IN ('ip', 'email')),
    subject text NOT NULL CHECK (subject ~ '^[0-9a-f]{64}$'),
    expires_at timestamptz NOT NULL,
    attempts smallint NOT NULL CHECK (attempts BETWEEN 1 AND 6),
    PRIMARY KEY (scope, subject, expires_at)
);

CREATE INDEX IF NOT EXISTS inquiry_received_at ON redrock_inquiries.inquiry (received_at);
CREATE INDEX IF NOT EXISTS rate_window_expires_at ON redrock_inquiries.rate_window (expires_at);
REVOKE ALL ON ALL TABLES IN SCHEMA redrock_inquiries FROM PUBLIC;

COMMIT;
