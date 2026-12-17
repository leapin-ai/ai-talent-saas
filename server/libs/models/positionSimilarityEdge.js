module.exports = ({ DataTypes, definePrimaryType, options }) => {
  return {
    model: {
      sourcePositionId: definePrimaryType('sourcePositionId', {
        comment: '源岗位 ID（similarity source.role_id）'
      }),
      targetPositionId: definePrimaryType('targetPositionId', {
        comment: '目标岗位 ID（similarity target.role_id）'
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
        comment: '任务对列表'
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
        foreignKey: 'sourcePositionId',
        as: 'sourcePosition',
        allowNull: false,
        onDelete: 'CASCADE'
      });
      positionSimilarityEdge.belongsTo(position, {
        foreignKey: 'targetPositionId',
        as: 'targetPosition',
        allowNull: false,
        onDelete: 'CASCADE'
      });
      positionSimilarityEdge.belongsTo(options.getTenantModels().tenant, { allowNull: false });
    },
    options: {
      comment: '岗位相似度边（Readiness /role/similarity 落库）',
      indexes: [
        {
          name: 't_position_similarity_edge_unique',
          fields: ['tenant_id', 'source_position_id', 'target_position_id'],
          unique: true,
          where: { deleted_at: null }
        },
        {
          name: 't_position_similarity_edge_source',
          fields: ['tenant_id', 'source_position_id'],
          where: { deleted_at: null }
        },
        {
          name: 't_position_similarity_edge_target',
          fields: ['tenant_id', 'target_position_id'],
          where: { deleted_at: null }
        }
      ]
    }
  };
};
