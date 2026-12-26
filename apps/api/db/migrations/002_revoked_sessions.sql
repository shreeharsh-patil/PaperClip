-- Signing out must also end a copy of the session cookie, so signed-out tokens are remembered until they expire.
CREATE TABLE IF NOT EXISTS revoked_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

-- One active subscription per user, and no payment recorded twice.
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_active ON subscriptions (user_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS invoices_payment ON invoices (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
