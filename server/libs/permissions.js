/**
 * 管理端权限树 — 按侧栏四大模块 + 通用重组。
 * code 路径含分组前缀，例如 tenant-admin:strategy:position-management:view。
 *
 * - 组织人才战略 strategy：总览 / 岗位转型 / 人员就绪度
 * - 人才管理 management：内部人才市场（发现）/ 人才盘点
 * - 人才招聘 acquisition：职位 / 候选人 / 模型 / 洞察
 * - 人才发展 development：AI入职 / AI教练
 * - 通用 general：个人档案 / 岗位列表（原市场）/ 员工列表（原市场）/ 应用中心
 */
module.exports = {
  modules: [
    {
      name: '管理端',
      code: 'tenant-admin',
      modules: [
        {
          name: '组织人才战略',
          code: 'strategy',
          modules: [
            {
              name: '总览',
              code: 'workforce-overview',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ]
            },
            {
              name: '岗位转型',
              code: 'position-management',
              permissions: [
                {
                  name: '创建',
                  code: 'create'
                },
                {
                  name: '查看',
                  code: 'view'
                },
                {
                  name: '编辑',
                  code: 'edit'
                },
                {
                  name: '发布',
                  code: 'publish'
                },
                {
                  name: 'AI岗位分析',
                  code: 'analyze'
                },
                {
                  name: '邀请评估',
                  code: 'invite'
                },
                {
                  name: '邀请记录',
                  code: 'invite-records'
                },
                {
                  name: '修改邀请状态',
                  code: 'invite-status'
                },
                {
                  name: '分享报告',
                  code: 'share'
                },
                {
                  name: '删除',
                  code: 'remove'
                }
              ]
            },
            {
              name: '人员就绪度',
              code: 'employee-profile',
              permissions: [
                {
                  name: '创建',
                  code: 'create'
                },
                {
                  name: '查看',
                  code: 'view'
                },
                {
                  name: '编辑',
                  code: 'edit'
                },
                {
                  name: '关联用户',
                  code: 'link-user'
                },
                {
                  name: '分享报告',
                  code: 'share'
                },
                {
                  name: '删除',
                  code: 'remove'
                }
              ],
              modules: [
                {
                  name: '人才',
                  code: 'talent',
                  permissions: [
                    {
                      name: '查看',
                      code: 'view'
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          name: '人才管理',
          code: 'management',
          modules: [
            {
              name: '内部人才市场',
              code: 'talent-marketplace',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ],
              modules: [
                {
                  name: '岗位列表',
                  code: 'position',
                  permissions: [
                    {
                      name: '创建',
                      code: 'create'
                    },
                    {
                      name: '查看',
                      code: 'view'
                    },
                    {
                      name: '编辑',
                      code: 'edit'
                    },
                    {
                      name: '发布',
                      code: 'publish'
                    },
                    {
                      name: '删除',
                      code: 'remove'
                    }
                  ]
                },
                {
                  name: '员工列表',
                  code: 'employee',
                  permissions: [
                    {
                      name: '创建',
                      code: 'create'
                    },
                    {
                      name: '查看',
                      code: 'view'
                    },
                    {
                      name: '编辑',
                      code: 'edit'
                    },
                    {
                      name: '关联用户',
                      code: 'link-user'
                    },
                    {
                      name: '删除',
                      code: 'remove'
                    }
                  ]
                }
              ]
            },
            {
              name: '人才盘点',
              code: 'talent-review',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                },
                {
                  name: '创建项目',
                  code: 'create'
                },
                {
                  name: '发送邀请',
                  code: 'invite'
                }
              ]
            }
          ]
        },
        {
          name: '人才招聘',
          code: 'acquisition',
          modules: [
            {
              name: '职位',
              code: 'jobs',
              permissions: [{ name: '查看', code: 'view' }]
            },
            {
              name: '候选人',
              code: 'candidates',
              permissions: [{ name: '查看', code: 'view' }]
            },
            {
              name: '模型',
              code: 'models',
              permissions: [{ name: '查看', code: 'view' }]
            },
            {
              name: '洞察',
              code: 'insights',
              permissions: [{ name: '查看', code: 'view' }]
            }
          ]
        },
        {
          name: '人才发展',
          code: 'development',
          modules: [
            {
              name: 'AI入职',
              code: 'ai-onboarding',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ]
            },
            {
              name: 'AI教练',
              code: 'talent-coach',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ]
            }
          ]
        },
        {
          name: '通用',
          code: 'general',
          modules: [
            {
              name: '个人档案',
              code: 'home',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ],
              modules: [
                {
                  name: '个人信息',
                  code: 'header',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '档案数据与详情',
                  code: 'profile-data',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '就绪度',
                  code: 'readiness',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '优势',
                  code: 'advantages',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '任职时长',
                  code: 'duration',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '证书与执照',
                  code: 'certificates',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '晋升历史',
                  code: 'promotion-history',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '技能指标',
                  code: 'skill-metrics',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '意向岗位',
                  code: 'target-position',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '流动性偏好',
                  code: 'mobility-preference',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '兴趣爱好',
                  code: 'hobbies',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '绩效评价',
                  code: 'performance-review',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '成长计划',
                  code: 'career-plan',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                },
                {
                  name: '岗位匹配',
                  code: 'ai-recommend',
                  permissions: [
                    {
                      name: '显示',
                      code: 'view'
                    }
                  ]
                }
              ]
            },
            {
              name: '应用中心',
              code: 'app-center',
              permissions: [
                {
                  name: '查看',
                  code: 'view'
                }
              ]
            }
          ]
        }
      ]
    },
    {
      name: '设置',
      code: 'setting',
      modules: []
    },
    {
      name: '员工端',
      code: 'tenant-user',
      modules: []
    }
  ]
};
