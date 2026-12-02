-- 就绪度问卷邀请：记录发送邮件语言，重发时沿用（幂等，仅修改已有表）

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_readiness_invite'
  ) THEN
    ALTER TABLE t_readiness_invite ADD COLUMN IF NOT EXISTS "language" VARCHAR(16) NULL;
    COMMENT ON COLUMN t_readiness_invite."language" IS '邮件语言 zh-CN|en-US（与首次发送一致，重发沿用）';
  END IF;
END $$;
