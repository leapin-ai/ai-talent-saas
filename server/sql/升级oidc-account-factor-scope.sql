-- fastify-oidc ≥0.1.27：应用级 / 租户级 MFA 验证因子按 scope 隔离
-- 存量行默认 scope=app；幂等，表不存在则跳过
-- 对应表：t_oidc_account_totp / t_oidc_account_webauthn / t_oidc_account_recovery_code

DO $$
DECLARE
  idx record;
BEGIN
  -- ---------- account_totp：唯一约束从 account_id 改为 (account_id, scope) ----------
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_oidc_account_totp'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 't_oidc_account_totp' AND column_name = 'scope'
    ) THEN
      ALTER TABLE t_oidc_account_totp
        ADD COLUMN "scope" VARCHAR(16) NOT NULL DEFAULT 'app';
    END IF;

    COMMENT ON COLUMN t_oidc_account_totp."scope" IS '所属级别：app 应用级 / tenant 租户级，两级各自独立';

    -- 去掉旧的 account_id 单列唯一索引（名称因环境可能不同，按列集合匹配）
    FOR idx IN
      SELECT i.relname AS index_name
      FROM pg_class t
      JOIN pg_index x ON x.indrelid = t.oid
      JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 't_oidc_account_totp'
        AND x.indisunique
        AND NOT x.indisprimary
        AND (
          SELECT array_agg(a.attname ORDER BY k.ord)
          FROM unnest(x.indkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        ) = ARRAY['account_id']::name[]
    LOOP
      EXECUTE format('DROP INDEX IF EXISTS %I', idx.index_name);
    END LOOP;

    CREATE UNIQUE INDEX IF NOT EXISTS t_oidc_account_totp_account_id_scope
      ON t_oidc_account_totp (account_id, scope);
  END IF;

  -- ---------- account_webauthn：补 scope，索引改为 (account_id, scope) ----------
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_oidc_account_webauthn'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 't_oidc_account_webauthn' AND column_name = 'scope'
    ) THEN
      ALTER TABLE t_oidc_account_webauthn
        ADD COLUMN "scope" VARCHAR(16) NOT NULL DEFAULT 'app';
    END IF;

    COMMENT ON COLUMN t_oidc_account_webauthn."scope" IS '所属级别：app 应用级 / tenant 租户级，两级各自独立';

    -- 旧的非唯一 account_id 单列索引可留可删；新复合索引按需建
    CREATE INDEX IF NOT EXISTS t_oidc_account_webauthn_account_id_scope
      ON t_oidc_account_webauthn (account_id, scope);
  END IF;

  -- ---------- account_recovery_code：补 scope，索引改为 (account_id, scope) ----------
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_oidc_account_recovery_code'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 't_oidc_account_recovery_code' AND column_name = 'scope'
    ) THEN
      ALTER TABLE t_oidc_account_recovery_code
        ADD COLUMN "scope" VARCHAR(16) NOT NULL DEFAULT 'app';
    END IF;

    COMMENT ON COLUMN t_oidc_account_recovery_code."scope" IS '所属级别：app 应用级 / tenant 租户级，两级各自独立';

    CREATE INDEX IF NOT EXISTS t_oidc_account_recovery_code_account_id_scope
      ON t_oidc_account_recovery_code (account_id, scope);
  END IF;
END $$;
