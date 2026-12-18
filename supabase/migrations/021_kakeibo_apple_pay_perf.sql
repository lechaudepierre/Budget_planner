-- Migration 021: Kakeibo pillars & rituals, Apple Pay inbox + webhook tokens, single-roundtrip month snapshot RPC

-- ============================================
-- 1. Kakeibo pillars & savings flag on categories
-- ============================================
ALTER TABLE public.budget_categories
	ADD COLUMN IF NOT EXISTS pillar TEXT CHECK (pillar IN ('needs', 'wants', 'culture', 'extra')),
	ADD COLUMN IF NOT EXISTS is_savings BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.budget_categories.pillar IS
	'Kakeibo pillar for variable envelopes: needs (Essentiels), wants (Envies), culture (Culture & Soi), extra (Imprévus & Extras, isolated from daily remaining)';
COMMENT ON COLUMN public.budget_categories.is_savings IS
	'True for fixed recurring transfers that are actually savings (e.g. pension, savings account transfers) — counted as savings rather than expenses';

-- Smart backfill for existing categories (idempotent)
UPDATE public.budget_categories
SET is_savings = true
WHERE type = 'fixed'
  AND is_savings = false
  AND name ~* '(épargne|epargne|save|saving|invest|pension|placement)';

UPDATE public.budget_categories
SET pillar = CASE
	WHEN name ~* '(no[eë]l|cadeau|impr[eé]vu|extra|craquage|vacance|voyage)' THEN 'extra'
	WHEN name ~* '\y(sport|tennis|gym|fitness|livre|musique|concert|cin[eé]|culture|cours|padel)\y' THEN 'culture'
	WHEN name ~* '(kiff|teuf|f[eê]te|resto|bar|sortie|plaisir|loisir|shopping|v[eê]t|soir[eé]e)' THEN 'wants'
	ELSE 'needs'
END
WHERE type = 'variable'
  AND pillar IS NULL;

-- ============================================
-- 2. Kakeibo monthly intention, reflection & savings goal
-- ============================================
ALTER TABLE public.monthly_budgets
	ADD COLUMN IF NOT EXISTS intention TEXT,
	ADD COLUMN IF NOT EXISTS reflection TEXT,
	ADD COLUMN IF NOT EXISTS savings_goal NUMERIC(12, 2) CHECK (savings_goal IS NULL OR savings_goal >= 0);

COMMENT ON COLUMN public.monthly_budgets.intention IS 'Short Kakeibo monthly intention displayed gently at the top of the app';
COMMENT ON COLUMN public.monthly_budgets.reflection IS 'End-of-month Kakeibo reflection saved on closing';
COMMENT ON COLUMN public.monthly_budgets.savings_goal IS 'Optional monthly Kakeibo savings target';

-- ============================================
-- 3. Apple Pay / Shortcut Inbox
-- ============================================
CREATE TABLE IF NOT EXISTS public.inbox_transactions (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
	amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
	merchant TEXT NOT NULL DEFAULT '',
	card TEXT,
	date DATE NOT NULL DEFAULT CURRENT_DATE,
	source TEXT NOT NULL DEFAULT 'apple_pay',
	status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed')),
	expense_id UUID REFERENCES public.expenses(id) ON DELETE SET NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inbox_user_pending
	ON public.inbox_transactions (user_id, created_at DESC)
	WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_inbox_expense_id
	ON public.inbox_transactions (expense_id)
	WHERE expense_id IS NOT NULL;

ALTER TABLE public.inbox_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own inbox" ON public.inbox_transactions;
CREATE POLICY "Users select own inbox"
	ON public.inbox_transactions FOR SELECT TO authenticated
	USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users insert own inbox" ON public.inbox_transactions;
CREATE POLICY "Users insert own inbox"
	ON public.inbox_transactions FOR INSERT TO authenticated
	WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own inbox" ON public.inbox_transactions;
CREATE POLICY "Users update own inbox"
	ON public.inbox_transactions FOR UPDATE TO authenticated
	USING ((SELECT auth.uid()) = user_id)
	WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users delete own inbox" ON public.inbox_transactions;
CREATE POLICY "Users delete own inbox"
	ON public.inbox_transactions FOR DELETE TO authenticated
	USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.inbox_transactions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inbox_transactions TO authenticated;

-- ============================================
-- 4. Personal webhook tokens for iOS Shortcuts
-- ============================================
CREATE TABLE IF NOT EXISTS public.user_webhook_tokens (
	user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	last_used_at TIMESTAMPTZ
);

ALTER TABLE public.user_webhook_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own webhook token" ON public.user_webhook_tokens;
CREATE POLICY "Users select own webhook token"
	ON public.user_webhook_tokens FOR SELECT TO authenticated
	USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users insert own webhook token" ON public.user_webhook_tokens;
CREATE POLICY "Users insert own webhook token"
	ON public.user_webhook_tokens FOR INSERT TO authenticated
	WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own webhook token" ON public.user_webhook_tokens;
CREATE POLICY "Users update own webhook token"
	ON public.user_webhook_tokens FOR UPDATE TO authenticated
	USING ((SELECT auth.uid()) = user_id)
	WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users delete own webhook token" ON public.user_webhook_tokens;
CREATE POLICY "Users delete own webhook token"
	ON public.user_webhook_tokens FOR DELETE TO authenticated
	USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON public.user_webhook_tokens FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_webhook_tokens TO authenticated;

-- Secure ingestion RPC called by /api/inbox using the SHA-256 hash of a 256-bit personal token.
CREATE OR REPLACE FUNCTION public.ingest_apple_pay_transaction(
	p_token_hash TEXT,
	p_amount NUMERIC,
	p_merchant TEXT DEFAULT '',
	p_card TEXT DEFAULT NULL,
	p_date DATE DEFAULT CURRENT_DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	v_user_id UUID;
	v_id UUID;
BEGIN
	IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
		RAISE EXCEPTION 'invalid_token' USING ERRCODE = '28000';
	END IF;

	IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN
		RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
	END IF;

	SELECT user_id INTO v_user_id
	FROM public.user_webhook_tokens
	WHERE token_hash = p_token_hash;

	IF v_user_id IS NULL THEN
		RAISE EXCEPTION 'invalid_token' USING ERRCODE = '28000';
	END IF;

	UPDATE public.user_webhook_tokens
	SET last_used_at = now()
	WHERE user_id = v_user_id;

	INSERT INTO public.inbox_transactions (user_id, amount, merchant, card, date, source, status)
	VALUES (
		v_user_id,
		ROUND(p_amount, 2),
		LEFT(COALESCE(TRIM(p_merchant), ''), 160),
		NULLIF(LEFT(COALESCE(TRIM(p_card), ''), 80), ''),
		COALESCE(p_date, CURRENT_DATE),
		'apple_pay',
		'pending'
	)
	RETURNING id INTO v_id;

	RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_apple_pay_transaction(TEXT, NUMERIC, TEXT, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingest_apple_pay_transaction(TEXT, NUMERIC, TEXT, TEXT, DATE) TO anon, authenticated;

-- ============================================
-- 5. Single-roundtrip Month Snapshot RPC (SECURITY INVOKER)
-- ============================================
CREATE OR REPLACE FUNCTION public.get_month_snapshot(p_today DATE DEFAULT CURRENT_DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
	v_uid UUID := (SELECT auth.uid());
	v_active RECORD;
	v_prev RECORD;
	v_end DATE;
BEGIN
	IF v_uid IS NULL THEN
		RETURN NULL;
	END IF;

	SELECT id, month, income, start_date, end_date, intention, reflection, savings_goal
	INTO v_active
	FROM public.monthly_budgets
	WHERE user_id = v_uid AND is_archived = false
	LIMIT 1;

	IF v_active IS NULL THEN
		RETURN NULL;
	END IF;

	v_end := COALESCE(
		v_active.end_date,
		GREATEST(p_today, (v_active.start_date + INTERVAL '1 month')::DATE)
	);

	SELECT id, month, income, savings_goal
	INTO v_prev
	FROM public.monthly_budgets
	WHERE user_id = v_uid AND is_archived = true
	ORDER BY start_date DESC
	LIMIT 1;

	RETURN jsonb_build_object(
		'active', jsonb_build_object(
			'id', v_active.id,
			'month', v_active.month,
			'income', v_active.income,
			'start_date', v_active.start_date,
			'end_date', v_active.end_date,
			'intention', v_active.intention,
			'reflection', v_active.reflection,
			'savings_goal', v_active.savings_goal
		),
		'categories', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', c.id,
				'name', c.name,
				'type', c.type,
				'icon', c.icon,
				'pillar', c.pillar,
				'is_savings', c.is_savings
			) ORDER BY c.sort_order)
			FROM public.budget_categories c
			WHERE c.user_id = v_uid
		), '[]'::jsonb),
		'allocations', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'category_id', cb.category_id,
				'amount', cb.amount
			))
			FROM public.category_budgets cb
			INNER JOIN public.budget_categories c ON c.id = cb.category_id
			WHERE c.user_id = v_uid AND cb.month = v_active.month
		), '[]'::jsonb),
		'expenses', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', e.id,
				'category_id', e.category_id,
				'amount', e.amount,
				'date', e.date,
				'description', e.description,
				'created_at', e.created_at
			) ORDER BY e.date DESC, e.created_at DESC)
			FROM public.expenses e
			WHERE e.user_id = v_uid
			  AND e.date >= v_active.start_date
			  AND e.date <= v_end
		), '[]'::jsonb),
		'accounts', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', a.id,
				'account_type', a.account_type,
				'created_at', a.created_at
			) ORDER BY a.created_at)
			FROM public.accounts a
			WHERE a.user_id = v_uid
		), '[]'::jsonb),
		'inbox', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', i.id,
				'amount', i.amount,
				'merchant', i.merchant,
				'card', i.card,
				'date', i.date,
				'created_at', i.created_at
			) ORDER BY i.created_at DESC)
			FROM public.inbox_transactions i
			WHERE i.user_id = v_uid AND i.status = 'pending'
		), '[]'::jsonb),
		'merchantHints', COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'merchant', sub.m,
				'category_id', sub.category_id
			))
			FROM (
				SELECT DISTINCT ON (LOWER(TRIM(e.description)))
					LOWER(TRIM(e.description)) AS m,
					e.category_id
				FROM public.expenses e
				INNER JOIN public.budget_categories c ON c.id = e.category_id
				WHERE e.user_id = v_uid
				  AND c.type = 'variable'
				  AND e.description IS NOT NULL
				  AND LENGTH(TRIM(e.description)) >= 2
				  AND e.date >= (p_today - INTERVAL '120 days')::DATE
				ORDER BY LOWER(TRIM(e.description)), e.created_at DESC
			) sub
		), '[]'::jsonb),
		'prevMonth', CASE WHEN v_prev IS NULL THEN NULL ELSE jsonb_build_object(
			'month', v_prev.month,
			'income', v_prev.income,
			'savings_goal', v_prev.savings_goal,
			'allocations', COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'category_id', cb.category_id,
					'amount', cb.amount
				))
				FROM public.category_budgets cb
				INNER JOIN public.budget_categories c ON c.id = cb.category_id
				WHERE c.user_id = v_uid AND cb.month = v_prev.month AND c.type = 'variable'
			), '[]'::jsonb)
		) END,
		'hasWebhookToken', EXISTS(
			SELECT 1 FROM public.user_webhook_tokens t WHERE t.user_id = v_uid
		)
	);
END;
$$;

REVOKE ALL ON FUNCTION public.get_month_snapshot(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_month_snapshot(DATE) TO authenticated;

-- Helpful composite index for fast expenses period scan
CREATE INDEX IF NOT EXISTS idx_expenses_user_date
	ON public.expenses (user_id, date DESC, created_at DESC);
