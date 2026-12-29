-- TA 人工面试安排：记录日历选择的结束时间（幂等，仅修改已有表）

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_ta_interview'
  ) THEN
    ALTER TABLE t_ta_interview ADD COLUMN IF NOT EXISTS "end_at" TIMESTAMP WITH TIME ZONE NULL;
    COMMENT ON COLUMN t_ta_interview."end_at" IS '面试结束时间';
  END IF;
END $$;
