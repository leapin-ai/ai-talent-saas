module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      positionIdLow: definePrimaryType('positionIdLow', {
        comment: '无向边一端（字典序较小的岗位 ID）'
      }),
      positionIdHigh: definePrimaryType('positionIdHigh', {
        comment: '无向边另一端（字典序较大的岗位 ID）'
      }),
      overlapRate: {
        type: DataTypes.INTEGER,
        allowNull: true,
        comment: '岗级 overlap_rate 0-100'
      },
      orgMoveAction: {
        type: DataTypes.STRING(32),
        allowNull: true,
        comment: 'merge|redesign|restructure|keep_separate'
      },
      suggestedOrgMove: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'suggested_org_move { summary, openings }'
      },
      taskPairs: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
        comment: '任务对列表（source_* 对应 positionIdLow，target_* 对应 positionIdHigh）'
      },
      facets: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: '可选审计字段'
      },
      computedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '最近一次计算时间'
      }
    },
    associate: ({ positionSimilarityEdge, position }) => {
      positionSimilarityEdge.belongsTo(position, {
        foreignKey: 'positionIdLow',
        as: 'positionLow',
        allowNull: false,
        onDelete: 'CASCADE'
      });
      positionSimilarityEdge.belongsTo(position, {
        foreignKey: 'positionIdHigh',
        as: 'positionHigh',
        allowNull: false,
        onDelete: 'CASCADE'
      });
      positionSimilarityEdge.belongsTo(options.getTenantModels().tenant, { allowNull: false });
    },
    options: {
      comment: '岗位相似度无向边（租户内 A-B = B-A，只存一份）',
      indexes: [
        {
          name: 't_position_similarity_edge_unique',
          fields: ['tenant_id', 'position_id_low', 'position_id_high'],
          unique: true,
          where: { deleted_at: null }
        },
        {
          name: 't_position_similarity_edge_low',
          fields: ['tenant_id', 'position_id_low'],
          where: { deleted_at: null }
        },
        {
          name: 't_position_similarity_edge_high',
          fields: ['tenant_id', 'position_id_high'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
