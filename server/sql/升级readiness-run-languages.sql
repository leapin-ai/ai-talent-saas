-- 岗位分析流程：经理问卷 / 员工问卷 / 报告 三语言（幂等，仅修改已有表）

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_readiness_run'
  ) THEN
    -- 复用已有 language 枚举类型（若无则退回 VARCHAR）
    IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_t_readiness_run_language') THEN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 't_readiness_run' AND column_name = 'manager_questionnaire_language'
      ) THEN
        ALTER TABLE t_readiness_run
          ADD COLUMN "manager_questionnaire_language" "enum_t_readiness_run_language" NOT NULL DEFAULT 'zh-CN';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 't_readiness_run' AND column_name = 'employee_questionnaire_language'
      ) THEN
        ALTER TABLE t_readiness_run
          ADD COLUMN "employee_questionnaire_language" "enum_t_readiness_run_language" NOT NULL DEFAULT 'zh-CN';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 't_readiness_run' AND column_name = 'report_language'
      ) THEN
        ALTER TABLE t_readiness_run
          ADD COLUMN "report_language" "enum_t_readiness_run_language" NOT NULL DEFAULT 'zh-CN';
      END IF;
    ELSE
      ALTER TABLE t_readiness_run ADD COLUMN IF NOT EXISTS "manager_questionnaire_language" VARCHAR(16) NOT NULL DEFAULT 'zh-CN';
      ALTER TABLE t_readiness_run ADD COLUMN IF NOT EXISTS "employee_questionnaire_language" VARCHAR(16) NOT NULL DEFAULT 'zh-CN';
      ALTER TABLE t_readiness_run ADD COLUMN IF NOT EXISTS "report_language" VARCHAR(16) NOT NULL DEFAULT 'zh-CN';
    END IF;

    COMMENT ON COLUMN t_readiness_run."manager_questionnaire_language" IS '经理问卷语言 zh-CN|en-US';
    COMMENT ON COLUMN t_readiness_run."employee_questionnaire_language" IS '员工问卷语言 zh-CN|en-US';
    COMMENT ON COLUMN t_readiness_run."report_language" IS '报告语言（中间分析阶段共用） zh-CN|en-US';

    -- 历史行：三字段若仍为默认且 language 有值，用 language 回填一次（仅当三列都仍是默认 zh-CN 且 language 为 en-US）
    UPDATE t_readiness_run
    SET
      "manager_questionnaire_language" = "language",
      "employee_questionnaire_language" = "language",
      "report_language" = "language"
    WHERE "language" IS NOT NULL
      AND "language"::text IN ('zh-CN', 'en-US')
      AND "manager_questionnaire_language"::text = 'zh-CN'
      AND "employee_questionnaire_language"::text = 'zh-CN'
      AND "report_language"::text = 'zh-CN'
      AND "language"::text <> 'zh-CN';
  END IF;
END $$;
