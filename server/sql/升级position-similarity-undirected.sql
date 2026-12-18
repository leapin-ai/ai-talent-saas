-- 岗位相似度边改为无向（position_id_low / position_id_high），幂等，仅修改已有表

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 't_position_similarity_edge'
  ) THEN
    -- 新列
    ALTER TABLE t_position_similarity_edge
      ADD COLUMN IF NOT EXISTS "position_id_low" BIGINT;
    ALTER TABLE t_position_similarity_edge
      ADD COLUMN IF NOT EXISTS "position_id_high" BIGINT;

    COMMENT ON COLUMN t_position_similarity_edge."position_id_low" IS '无向边一端（字典序较小的岗位 ID）';
    COMMENT ON COLUMN t_position_similarity_edge."position_id_high" IS '无向边另一端（字典序较大的岗位 ID）';

    -- 从旧有向列回填（仅当旧列仍在）
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 't_position_similarity_edge'
        AND column_name = 'source_position_id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 't_position_similarity_edge'
        AND column_name = 'target_position_id'
    ) THEN
      UPDATE t_position_similarity_edge
      SET
        "position_id_low" = LEAST("source_position_id", "target_position_id"),
        "position_id_high" = GREATEST("source_position_id", "target_position_id")
      WHERE "position_id_low" IS NULL
         OR "position_id_high" IS NULL
         OR "position_id_low" <> LEAST("source_position_id", "target_position_id")
         OR "position_id_high" <> GREATEST("source_position_id", "target_position_id");
    END IF;

    -- 软删重复无向对：同租户同 low/high 仅保留 computed_at / id 最新的一条
    WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY tenant_id, "position_id_low", "position_id_high"
          ORDER BY "computed_at" DESC NULLS LAST, id DESC
        ) AS rn
      FROM t_position_similarity_edge
      WHERE deleted_at IS NULL
        AND "position_id_low" IS NOT NULL
        AND "position_id_high" IS NOT NULL
    )
    UPDATE t_position_similarity_edge e
    SET deleted_at = NOW()
    FROM ranked r
    WHERE e.id = r.id
      AND r.rn > 1
      AND e.deleted_at IS NULL;

    -- 旧唯一索引（有向）
    DROP INDEX IF EXISTS t_position_similarity_edge_unique;
    DROP INDEX IF EXISTS t_position_similarity_edge_source;
    DROP INDEX IF EXISTS t_position_similarity_edge_target;

    -- 新唯一 / 查询索引
    CREATE UNIQUE INDEX IF NOT EXISTS t_position_similarity_edge_unique
      ON t_position_similarity_edge (tenant_id, "position_id_low", "position_id_high")
      WHERE deleted_at IS NULL;

    CREATE INDEX IF NOT EXISTS t_position_similarity_edge_low
      ON t_position_similarity_edge (tenant_id, "position_id_low")
      WHERE deleted_at IS NULL;

    CREATE INDEX IF NOT EXISTS t_position_similarity_edge_high
      ON t_position_similarity_edge (tenant_id, "position_id_high")
      WHERE deleted_at IS NULL;

    -- 丢掉指向旧有向列的外键后再删列，避免 Sequelize sync 混淆
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 't_position_similarity_edge'
        AND column_name = 'source_position_id'
    ) THEN
      ALTER TABLE t_position_similarity_edge DROP CONSTRAINT IF EXISTS t_position_similarity_edge_source_position_id_fkey;
      ALTER TABLE t_position_similarity_edge DROP COLUMN "source_position_id";
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 't_position_similarity_edge'
        AND column_name = 'target_position_id'
    ) THEN
      ALTER TABLE t_position_similarity_edge DROP CONSTRAINT IF EXISTS t_position_similarity_edge_target_position_id_fkey;
      ALTER TABLE t_position_similarity_edge DROP COLUMN "target_position_id";
    END IF;
  END IF;
END $$;
