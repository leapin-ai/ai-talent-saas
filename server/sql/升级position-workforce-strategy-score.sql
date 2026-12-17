-- 岗位劳动力策略卡保留 role_report.workforce_strategy.score（幂等）

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_position_workforce_strategy'
  ) THEN
    ALTER TABLE t_position_workforce_strategy
      ADD COLUMN IF NOT EXISTS score DOUBLE PRECISION;
    COMMENT ON COLUMN t_position_workforce_strategy.score IS 'role_report.workforce_strategy 优先级分，越高越优先';
  END IF;
END $$;
