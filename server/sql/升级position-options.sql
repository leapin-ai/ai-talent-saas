-- 为 t_position 添加 options 扩展字段（幂等，仅修改已有表）
-- 供 resolvePositionRoleManager 等读取 managerName 等回退信息

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_position'
  ) THEN
    ALTER TABLE t_position
      ADD COLUMN IF NOT EXISTS "options" JSONB NOT NULL DEFAULT '{}'::jsonb;
    COMMENT ON COLUMN t_position."options" IS '扩展信息（如 managerName 等）';
  END IF;
END $$;
