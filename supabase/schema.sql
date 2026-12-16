-- TerritoryX Supabase Persistence Schema
-- Stores permanent creator_wallet ownership and cumulative 0.5% SPL-USDT Creator Rewards.

CREATE TABLE IF NOT EXISTS public.empires (
  id TEXT PRIMARY KEY,
  coord TEXT NOT NULL,
  empire_name TEXT NOT NULL,
  ticker TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#10B981',
  logo_url TEXT,
  creator_wallet TEXT NOT NULL,
  creator_rewards_earned NUMERIC(20, 6) NOT NULL DEFAULT 0,
  total_supply BIGINT NOT NULL DEFAULT 1000000,
  admin_free_shares BIGINT NOT NULL DEFAULT 20000,
  pool_share_pct NUMERIC(5, 2) NOT NULL DEFAULT 98,
  creator_kept_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  liquidity_pool_usdt NUMERIC(20, 6) NOT NULL DEFAULT 0,
  current_price NUMERIC(20, 8) NOT NULL DEFAULT 0.02,
  pool_configured BOOLEAN NOT NULL DEFAULT TRUE,
  is_genesis BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_empires_creator_wallet ON public.empires (creator_wallet);

CREATE TABLE IF NOT EXISTS public.creator_reward_txs (
  id TEXT PRIMARY KEY,
  empire_id TEXT NOT NULL REFERENCES public.empires(id) ON DELETE CASCADE,
  trade_type TEXT NOT NULL CHECK (trade_type IN ('BUY', 'SELL')),
  trade_usdt_amount NUMERIC(20, 6) NOT NULL,
  admin_fee_usdt NUMERIC(20, 6) NOT NULL,
  creator_reward_usdt NUMERIC(20, 6) NOT NULL,
  pool_usdt NUMERIC(20, 6) NOT NULL,
  creator_wallet TEXT NOT NULL,
  trader_wallet TEXT NOT NULL,
  tx_signature TEXT NOT NULL,
  on_chain_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creator_reward_txs_empire ON public.creator_reward_txs (empire_id);
CREATE INDEX IF NOT EXISTS idx_creator_reward_txs_creator ON public.creator_reward_txs (creator_wallet);
