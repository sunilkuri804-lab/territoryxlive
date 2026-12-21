-- TerritoryX Production Persistence & Realtime Sync Schema
-- Exclusive Supabase Source of Truth:
--   - public.empires (with 10x10 Field plot_index 0..99)
--   - public.user_holdings (user share balances; 98% locked pool / 2% Admin shares on Ew2J...FiDa)
--   - public.creator_reward_txs (0.3% Creator / 0.7% Admin Fee split ledger; 0.5%/0.5% during 12H War Winner boost)

CREATE TABLE IF NOT EXISTS public.empires (
  id TEXT PRIMARY KEY,
  coord TEXT NOT NULL,
  plot_index INTEGER,
  empire_name TEXT NOT NULL,
  ticker TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#4ade80',
  logo_url TEXT,
  creator_wallet TEXT NOT NULL,
  creator_rewards_earned NUMERIC(20, 6) NOT NULL DEFAULT 0,
  total_supply BIGINT NOT NULL DEFAULT 1000000000,
  admin_free_shares BIGINT NOT NULL DEFAULT 20000000,
  pool_share_pct NUMERIC(5, 2) NOT NULL DEFAULT 98,
  creator_kept_pct NUMERIC(5, 2) NOT NULL DEFAULT 2,
  circulating_curve_shares NUMERIC(24, 4) NOT NULL DEFAULT 0,
  liquidity_pool_usdt NUMERIC(20, 6) NOT NULL DEFAULT 0,
  volume_24h_usdt NUMERIC(20, 6) NOT NULL DEFAULT 0,
  current_price NUMERIC(20, 8) NOT NULL DEFAULT 0.000004,
  pool_configured BOOLEAN NOT NULL DEFAULT TRUE,
  is_genesis BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure plot_index column exists when upgrading an earlier schema
ALTER TABLE public.empires ADD COLUMN IF NOT EXISTS plot_index INTEGER;

CREATE INDEX IF NOT EXISTS idx_empires_creator_wallet ON public.empires (creator_wallet);
CREATE INDEX IF NOT EXISTS idx_empires_plot_index ON public.empires (plot_index);

CREATE TABLE IF NOT EXISTS public.user_holdings (
  id TEXT PRIMARY KEY,
  empire_id TEXT NOT NULL REFERENCES public.empires(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  user_email TEXT,
  shares NUMERIC(24, 4) NOT NULL DEFAULT 0,
  avg_entry_price NUMERIC(20, 8) NOT NULL DEFAULT 0.000004,
  total_invested_usdt NUMERIC(20, 6) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wallet_address, empire_id)
);

CREATE INDEX IF NOT EXISTS idx_user_holdings_wallet ON public.user_holdings (wallet_address);
CREATE INDEX IF NOT EXISTS idx_user_holdings_empire ON public.user_holdings (empire_id);
CREATE INDEX IF NOT EXISTS idx_user_holdings_email ON public.user_holdings (user_email);

CREATE TABLE IF NOT EXISTS public.creator_reward_txs (
  id TEXT PRIMARY KEY,
  empire_id TEXT NOT NULL REFERENCES public.empires(id) ON DELETE CASCADE,
  trade_type TEXT NOT NULL CHECK (trade_type IN ('BUY', 'SELL')),
  trade_usdt_amount NUMERIC(20, 6) NOT NULL,
  shares_amount NUMERIC(24, 4) NOT NULL DEFAULT 0,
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

-- Enable public read/write policies when RLS is turned on for anonymous/authenticated TerritoryX clients
ALTER TABLE public.empires ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_reward_txs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'empires' AND policyname = 'Allow public read empires'
  ) THEN
    CREATE POLICY "Allow public read empires" ON public.empires FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'empires' AND policyname = 'Allow public insert empires'
  ) THEN
    CREATE POLICY "Allow public insert empires" ON public.empires FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'empires' AND policyname = 'Allow public update empires'
  ) THEN
    CREATE POLICY "Allow public update empires" ON public.empires FOR UPDATE USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_holdings' AND policyname = 'Allow public read holdings'
  ) THEN
    CREATE POLICY "Allow public read holdings" ON public.user_holdings FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_holdings' AND policyname = 'Allow public insert holdings'
  ) THEN
    CREATE POLICY "Allow public insert holdings" ON public.user_holdings FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_holdings' AND policyname = 'Allow public update holdings'
  ) THEN
    CREATE POLICY "Allow public update holdings" ON public.user_holdings FOR UPDATE USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'creator_reward_txs' AND policyname = 'Allow public read txs'
  ) THEN
    CREATE POLICY "Allow public read txs" ON public.creator_reward_txs FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'creator_reward_txs' AND policyname = 'Allow public insert txs'
  ) THEN
    CREATE POLICY "Allow public insert txs" ON public.creator_reward_txs FOR INSERT WITH CHECK (true);
  END IF;
END $$;

-- Enable Supabase Realtime replication for live multi-user updates
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.empires;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.user_holdings;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.creator_reward_txs;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- Platform Config table storing the active in-app Admin Privy Solana wallet
CREATE TABLE IF NOT EXISTS public.platform_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_config ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_config' AND policyname = 'Allow public read platform_config'
  ) THEN
    CREATE POLICY "Allow public read platform_config" ON public.platform_config FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_config' AND policyname = 'Allow public upsert platform_config'
  ) THEN
    CREATE POLICY "Allow public upsert platform_config" ON public.platform_config FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_config' AND policyname = 'Allow public update platform_config'
  ) THEN
    CREATE POLICY "Allow public update platform_config" ON public.platform_config FOR UPDATE USING (true) WITH CHECK (true);
  END IF;
END $$;
