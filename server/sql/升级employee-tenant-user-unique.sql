-- employee.tenant_user_id 租户内部分唯一（幂等；先核对列名再建索引）

DO $$
DECLARE
  col_tenant text;
  col_user text;
  col_deleted text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_employee'
  ) THEN
    RETURN;
  END IF;

  SELECT column_name INTO col_tenant
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 't_employee'
    AND column_name IN ('tenant_id', 'tenantId')
  ORDER BY CASE column_name WHEN 'tenant_id' THEN 0 ELSE 1 END
  LIMIT 1;

  SELECT column_name INTO col_user
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 't_employee'
    AND column_name IN ('tenant_user_id', 'tenantUserId')
  ORDER BY CASE column_name WHEN 'tenant_user_id' THEN 0 ELSE 1 END
  LIMIT 1;

  SELECT column_name INTO col_deleted
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 't_employee'
    AND column_name IN ('deleted_at', 'deletedAt')
  ORDER BY CASE column_name WHEN 'deleted_at' THEN 0 ELSE 1 END
  LIMIT 1;

  IF col_tenant IS NULL OR col_user IS NULL THEN
    RAISE NOTICE 't_employee missing tenant/user column; skip unique index';
    RETURN;
  END IF;

  IF col_deleted IS NOT NULL THEN
    EXECUTE format(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_t_employee_tenant_user_uniq ON t_employee (%I, %I) WHERE %I IS NOT NULL AND %I IS NULL',
      col_tenant, col_user, col_user, col_deleted
    );
  ELSE
    EXECUTE format(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_t_employee_tenant_user_uniq ON t_employee (%I, %I) WHERE %I IS NOT NULL',
      col_tenant, col_user, col_user
    );
  END IF;
END $$;
