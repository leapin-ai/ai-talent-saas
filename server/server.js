const fastify = require('fastify')({
  logger: true,
  // 只信任本机和内网代理转发的客户端 IP，审计按真实 IP 记录和限流
  trustProxy: 'loopback,linklocal,uniquelocal',
  // 不用 audit.genReqId：应用中心宿主按 request.id 缓存租户上下文，不能取客户端传来的值
  querystringParser: str => require('qs').parse(str)
});

const fastifyEnv = require('@fastify/env');
const packageJson = require('./package.json');
const path = require('node:path');
const ensureSlash = require('@kne/ensure-slash');
const mcpInternalAuth = require('./libs/utils/mcp-internal-auth');
const audit = require('@kne/fastify-audit');
const { createAuditConnections, buildAuditOptions } = require('./libs/utils/audit-config');

const version = `v${packageJson.version.split('.')[0]}`;

const options = {
  name: 'project',
  prefix: `/api/${version}`,
  taskCron: '*/1 * * * *',
  getUserModel: () => {
    return fastify.account.models.user;
  },
  getTenantModels: () => {
    return {
      tenant: fastify.tenant.models.tenant,
      tenantUser: fastify.tenant.models.tenantUser,
      tenantOrg: fastify.tenant.models.tenantOrg
    };
  }
};

const createServer = () => {
  fastify.register(fastifyEnv, {
    dotenv: true,
    schema: {
      type: 'object',
      properties: {
        DB_DIALECT: { type: 'string', default: 'sqlite' },
        DB_HOST: { type: 'string', default: 'data.db' },
        DB_PORT: { type: 'number' },
        DB_USERNAME: { type: 'string' },
        DB_PASSWORD: { type: 'string' },
        DB_DATABASE: { type: 'string' },
        DB_TABLE_PREFIX: { type: 'string' },
        ENV: { type: 'string', default: 'local' },
        PORT: { type: 'number', default: 8040 },
        RESUME_PARSE_URL: { type: 'string' },
        RESUME_PARSE_KEY: { type: 'string' },
        SEARCH_API_URL: { type: 'string' },

        IS_TEST: { type: 'boolean', default: false },
        READINESS_API_URL: { type: 'string', default: '' },
        READINESS_COMPLETION_THRESHOLD: { type: 'number', default: 80 },
        READINESS_ANSWER_SYNC_CRON: { type: 'string', default: '*/5 * * * *' },
        TA_INTERVIEW_SYNC_CRON: { type: 'string', default: '*/10 * * * *' },
        TA_OWNER_DIGEST_CRON: { type: 'string', default: '0 8 * * *' },
        TA_INTERVIEW_REMIND_CRON: { type: 'string', default: '* * * * *' },
        SYNC_ORG_SYNC_CRON: { type: 'string', default: '0 * * * *' },
        PERIODIC_TASK_MAX_FAILURES: { type: 'number', default: 5 },

        ORIGIN: { type: 'string', default: '' },
        HTML_TO_PDF_API: { type: 'string', default: 'https://webpage-print.leapin-ai.com/api/v1/parseHtmlToPdf' },
        OIDC_KEY_SECRET: { type: 'string' },
        // 应用级 MFA：off 关闭 / admin 超管接口时校验 / all 登录后全员校验（须显式传入 oidc，勿只靠 process.env）
        OIDC_APP_MFA: { type: 'string', default: 'off' },
        TASK_CRON: { type: 'string', default: '' },
        OSS_REGION: { type: 'string' },
        OSS_BUCKET: { type: 'string' },
        OSS_ACCESS_KEY_ID: { type: 'string' },
        OSS_ACCESS_KEY_SECRET: { type: 'string' },
        OSS_ROLE_ARN: { type: 'string' },

        AWS_SES_ACCESS_KEY_ID: { type: 'string' },
        AWS_SES_SECRET_ACCESS_KEY: { type: 'string' },
        AWS_SES_REGION: { type: 'string' },
        AWS_SES_SOURCE_EMAIL: { type: 'string' },

        AWS_S3_REGION: { type: 'string' },
        AWS_S3_BUCKET: { type: 'string' },
        AWS_S3_ENDPOINT: { type: 'string' },
        AWS_S3_ACCESS_KEY_ID: { type: 'string' },
        AWS_S3_SECRET_ACCESS_KEY: { type: 'string' },
        AWS_S3_ROLE_ARN: { type: 'string' },

        ALISMTP_USER: { type: 'string' },
        ALISMTP_PASSWORD: { type: 'string' },
        ALISMTP_ENDPOINT: { type: 'string' },
        SMS_ACCESS_APP_ID: { type: 'string' },
        SMS_ACCESS_SECRET: { type: 'string' },

        SYNC_ORG_SECRET: { type: 'string' },
        SYNC_ORG_HOST: { type: 'string' },
        SYNC_ORG_TYPE: { type: 'string' },

        LLM_RUNNER_URL: { type: 'string', default: 'https://llm-runner.staging.leapin-ai.com' },
        LLM_RUNNER_TOKEN: { type: 'string' },
        LLM_POSITION_ANALYSIS_CONFIG_ID: { type: 'string', default: 'talent-saas-position-analysis-fill' },
        LLM_POSITION_ANALYSIS_PROVIDER: { type: 'string', default: 'azure' },
        LLM_HOST: { type: 'string' },
        LLM_KEY: { type: 'string' },
        LLM_MODEL: { type: 'string', default: 'qwen-plus' },
        AZURE_OPENAI_API_KEY: { type: 'string' },
        AZURE_OPENAI_RESOURCE_NAME: { type: 'string' },
        AZURE_OPENAI_API_VERSION: { type: 'string', default: '2024-08-01-preview' },
        AZURE_OPENAI_CHAT_DEPLOYMENT: { type: 'string' },
        AZURE_OPENAI_USE_DEPLOYMENT_URLS: { type: 'string', default: 'true' },

        ALI_ASR_APP_KEY: { type: 'string' },
        ALI_ASR_ACCESS_KEY_ID: { type: 'string' },
        ALI_ASR_ACCESS_KEY_SECRET: { type: 'string' },
        ALI_ASR_REGION: { type: 'string', default: 'cn-shanghai' },
        ALI_ASR_DOMAIN: { type: 'string', default: 'filetrans.cn-shanghai.aliyuncs.com' },
        ALI_ASR_API_VERSION: { type: 'string', default: '2018-08-17' },
        ALI_ASR_ENDPOINT: { type: 'string' },

        APP_MANAGER_ENABLED: { type: 'boolean', default: true },
        WEBHOOK_ENABLED: { type: 'boolean', default: true },
        APPS_ROOT: { type: 'string', default: '' },
        APPS_DB_DATABASE: { type: 'string', default: '' },

        AUDIT_ENABLED: { type: 'boolean', default: true },
        // 共用业务库时是否允许采集接口 body
        AUDIT_ALLOW_SHARED_DB: { type: 'boolean', default: false },
        AUDIT_DB_HOST: { type: 'string', default: '' },
        AUDIT_DB_PORT: { type: 'number' },
        AUDIT_DB_DATABASE: { type: 'string', default: '' },
        AUDIT_DB_USERNAME: { type: 'string', default: '' },
        AUDIT_DB_PASSWORD: { type: 'string', default: '' }
      }
    }
  });

  // 须早于其它路由注册，审计才能覆盖全部接口
  audit.createCollector(fastify);

  // 须早于其它路由注册，才能收集完整 OpenAPI；Signature 管理端读 /open-api.json
  const rootPackageJsonPath = path.join(__dirname, '../package.json');
  const appPackageJson = require('node:fs').existsSync(rootPackageJsonPath) ? require(rootPackageJsonPath) : packageJson;
  fastify.register(require('@fastify/swagger'), {
    openapi: {
      info: { title: appPackageJson.name, version: appPackageJson.version }
    }
  });

  fastify.register(require('fastify-cron'));

  fastify.register(require('@kne/fastify-intl'), {
    defaultLocale: 'zh-CN'
  });

  fastify.register(
    require('fastify-plugin')(async fastify => {
      const tablePrefix = fastify.config.DB_TABLE_PREFIX || null;

      fastify.register(require('@kne/fastify-sequelize'), {
        db: {
          dialect: fastify.config.DB_DIALECT,
          host: fastify.config.DB_HOST,
          port: fastify.config.DB_PORT,
          database: fastify.config.DB_DATABASE,
          username: fastify.config.DB_USERNAME,
          password: fastify.config.DB_PASSWORD,
          logging: false
        },
        prefix: tablePrefix || 't_',
        connections: Object.assign(
          createAuditConnections(fastify.config),
          fastify.config.APP_MANAGER_ENABLED && fastify.config.APPS_DB_DATABASE
            ? {
                appManagerApps: {
                  db: {
                    dialect: fastify.config.DB_DIALECT,
                    host: fastify.config.DB_HOST,
                    port: fastify.config.DB_PORT,
                    database: fastify.config.APPS_DB_DATABASE,
                    username: fastify.config.DB_USERNAME,
                    password: fastify.config.DB_PASSWORD,
                    logging: false
                  },
                  sqlPath: false,
                  modelsPath: null
                }
              }
            : {}
        ),
        modelsGlobOptions: {
          syncOptions: {}
        },
        getUserModel: options.getUserModel,
        getTenantModels: options.getTenantModels
      });

      // 先于 file-manager 挂上，直传票据复用这张 shorten 表。晚于 file-manager 时它会再注册一份，模型名都叫 shorten，表 t_file_manager_upload_shorten_shorten 不会被建出来。
      fastify.register(require('@kne/fastify-shorten'));

      const useS3 = !!fastify.config.AWS_S3_ACCESS_KEY_ID;
      const roleArn = useS3 ? fastify.config.AWS_S3_ROLE_ARN : fastify.config.OSS_ROLE_ARN;
      const directUpload = useS3
        ? {
            provider: 's3',
            s3: {
              region: fastify.config.AWS_S3_REGION,
              accessKeyId: fastify.config.AWS_S3_ACCESS_KEY_ID,
              accessKeySecret: fastify.config.AWS_S3_SECRET_ACCESS_KEY,
              bucket: fastify.config.AWS_S3_BUCKET,
              endpoint: fastify.config.AWS_S3_ENDPOINT || undefined,
              roleArn: roleArn || undefined
            }
          }
        : {
            provider: 'oss',
            oss: {
              region: fastify.config.OSS_REGION,
              accessKeyId: fastify.config.OSS_ACCESS_KEY_ID,
              accessKeySecret: fastify.config.OSS_ACCESS_KEY_SECRET,
              bucket: fastify.config.OSS_BUCKET,
              baseDir: 'on-boarding',
              roleArn: roleArn || undefined
            }
          };
      // 没有角色 ARN 时无法换分片临时凭证，全部走表单直传
      if (!roleArn) {
        directUpload.multipartThreshold = Number.MAX_SAFE_INTEGER;
      }
      fastify.register(require('@kne/fastify-file-manager'), {
        prefix: `${options.prefix}/static`,
        root: path.resolve('./static'),
        ossAdapter: () => {
          if (useS3) {
            return fastify.aws.services.oss;
          }
          return fastify.aliyun.services.oss;
        },
        // OSS 对象键带 on-boarding 前缀，与 fastify-aliyun 一致。S3 适配器按文件名读取，不拼 baseDir。
        directUpload
      });

      fastify.register(require('@kne/fastify-aliyun'), {
        prefix: `${options.prefix}/aliyun`,
        oss: {
          baseDir: 'on-boarding',
          region: fastify.config.OSS_REGION,
          accessKeyId: fastify.config.OSS_ACCESS_KEY_ID,
          accessKeySecret: fastify.config.OSS_ACCESS_KEY_SECRET,
          bucket: fastify.config.OSS_BUCKET
        }
      });

      // MCP call_api inject 凭一次性 nonce 放行；其余走 OIDC
      const authenticateUser = async request => {
        if (mcpInternalAuth.consume(request)) {
          return;
        }
        return fastify.oidc.authenticate.user(request);
      };
      // 这些插件先于 oidc 注册并在注册时取走钩子，所以延迟到请求时再读统一门面
      const authenticateAdmin = async request => fastify.authenticate.admin(request);
      const getAdminAuthenticate = () => [authenticateUser, authenticateAdmin];

      fastify.register(require('@kne/fastify-account'), {
        isTest: true,
        prefix: `${options.prefix}`,
        dbTableNamePrefix: tablePrefix ? `${tablePrefix}account_` : 't_account_',
        // 超管 getSuperAdminInfo.setting：平台管理 / Webhook / 审计菜单显隐
        getAdminSetting: ({ fastify: app }) => ({
          appManagerEnabled: !!app.config.APP_MANAGER_ENABLED,
          mcpEnabled: !!app.mcp,
          webhookEnabled: !!app.webhook,
          auditEnabled: !!app.audit
        }),
        getUserAuthenticate: () => authenticateUser,
        sendMessage: async ({ name, type, messageType, props }) => {
          const language = props.options?.language === 'zh-CN' ? 'zh-CN' : 'en-US';
          // messageType: 0:短信验证码，1:邮件验证码 type: 0:注册,2:登录,4:验证租户管理员,5:忘记密码,6:候选人登录验证
          if (messageType === 1 && type === 0) {
            await fastify.message.services.sendMessage({
              name,
              type: 0,
              code: `REGISTERCODE[${language}]`,
              props,
              options: {
                title: language === 'zh-CN' ? '注册验证码' : 'Registration verification code'
              }
            });
          }
          if (messageType === 1 && type === 5) {
            await fastify.message.services.sendMessage({
              name,
              type: 0,
              code: `RESETPASSWORDCODE[${language}]`,
              props: Object.assign({}, props, {
                url: `${ensureSlash(fastify.config.ORIGIN)}/account/reset-password/${props.token}${props.options?.referer ? `?referer=${props.options?.referer}` : ''}`
              }),
              options: {
                title: language === 'zh-CN' ? '重置密码' : 'Reset Password'
              }
            });
          }
          if (type === 6) {
            const themeColor = props.options?.themeColor || props.themeColor || '#2A5CAA';
            await fastify.message.services.sendMessage({
              name,
              type: (type => {
                if (type === 1) {
                  return 0;
                }
                if (type === 0) {
                  return 1;
                }
                return type;
              })(messageType),
              code: `CANDIDATECODE[${language}]`,
              props: Object.assign({}, props, { themeColor }),
              options: {
                title: language === 'zh-CN' ? '认证验证码' : 'Verification Code'
              }
            });
          }
        }
      });

      fastify.register(require('@kne/fastify-message'), {
        isTest: fastify.config.IS_TEST,
        dbTableNamePrefix: tablePrefix ? `${tablePrefix}message_` : 't_message_',
        emailConfig: {
          host: fastify.config.ALISMTP_ENDPOINT,
          port: 465,
          secure: true,
          user: fastify.config.AWS_SES_SOURCE_EMAIL || fastify.config.ALISMTP_USER,
          pass: fastify.config.ALISMTP_PASSWORD
        },
        getAuthenticate: getAdminAuthenticate,
        templateDir: path.join(__dirname, './messageTemplate'),
        senders: {
          0: fastify.config.AWS_SES_SOURCE_EMAIL && (mailOptions => fastify.aws.services.ses(mailOptions)),
          1: async ({ name, props, content }) => {
            return await fastify.task.services.executor({
              type: 'sms',
              task: {
                input: {
                  name,
                  props,
                  content
                }
              }
            });
          }
        }
      });

      // 兼容 @kne/fastify-tenant 硬编码 code=INVITETENANT：映射为 INVITETENANT[locale]
      // 语言优先 props.language，否则取租户 defaultLanguage；仅 zh-CN 用中文，其余默认英文
      // 2.x 发送失败不再抛错（只写失败记录），这里还原为抛错，业务侧沿用 try/catch 判断失败
      // 邀请/预览缺 themeColor 时兜底，避免 header background 为空导致主题色不显示
      const DEFAULT_MAIL_THEME_COLOR = '#4183F0';
      const ensureMailThemeProps = (props = {}) => (props.themeColor ? props : Object.assign({}, props, { themeColor: DEFAULT_MAIL_THEME_COLOR }));
      const resolveInviteTenantLanguage = async ({ language, tenantId }) => {
        if (language === 'zh-CN' || language === 'en-US') {
          return language;
        }
        if (tenantId && fastify.tenant?.models?.tenant) {
          const tenant = await fastify.tenant.models.tenant.findByPk(String(tenantId), { attributes: ['defaultLanguage'] });
          if (tenant?.defaultLanguage === 'zh-CN') {
            return 'zh-CN';
          }
        }
        return 'en-US';
      };
      fastify.register(
        require('fastify-plugin')(async fastify => {
          const originalSendMessage = fastify.message.services.sendMessage.bind(fastify.message.services);
          const originalTemplateRender = fastify.message.services.template.render.bind(fastify.message.services.template);
          fastify.message.services.sendMessage = async params => {
            let { code, options: targetOptions, props } = params;
            if (code === 'INVITETENANT') {
              const language = await resolveInviteTenantLanguage({
                language: params.props?.language,
                tenantId: params.tenantId
              });
              code = `INVITETENANT[${language}]`;
              targetOptions = Object.assign({}, targetOptions, {
                title: language === 'zh-CN' ? '加入租户邀请' : 'Tenant Invitation'
              });
            }
            // 所有邮件缺 themeColor 时补默认色（预览/发送 header 都依赖它）
            props = ensureMailThemeProps(props);
            const record = await originalSendMessage(Object.assign({}, params, { code, props, options: targetOptions }));
            if (!record || Number(record.status) === 1) {
              throw new Error(record?.error || '消息发送失败');
            }
            return record;
          };
          // 系统模版预览：variables 无 themeColor 示例时补默认色
          fastify.message.services.template.render = async ({ templateId, template, props }) => originalTemplateRender({ templateId, template, props: ensureMailThemeProps(props) });
        })
      );

      fastify.register(require('@kne/fastify-signature'), {
        prefix: `${options.prefix}/signature`,
        getUserAuthenticate: () => authenticateUser,
        getAdminAuthenticate: () => authenticateAdmin
      });

      if (fastify.config.WEBHOOK_ENABLED) {
        fastify.register(require('@kne/fastify-webhook'), {
          prefix: `${options.prefix}/webhook`,
          publicPrefix: `${options.prefix}/webhook`,
          dbTableNamePrefix: tablePrefix ? `${tablePrefix}webhook_` : 't_webhook_',
          getAuthenticate: getAdminAuthenticate
        });
      }

      // 周期任务多实例抢锁依赖 KVCache.acquire；须早于 fastify-task。sqlite 时由 task 使用进程内缓存
      if (!fastify.hasDecorator('KVCache') && fastify.config.DB_DIALECT === 'postgres') {
        await fastify.register(require('@kne/fastify-kv-cache'), {
          mode: 'pg',
          namespace: 'ai-talent-saas',
          syncDB: true,
          dbTableNamePrefix: tablePrefix || 't_',
          pg: {
            host: fastify.config.DB_HOST,
            port: fastify.config.DB_PORT,
            user: fastify.config.DB_USERNAME,
            password: fastify.config.DB_PASSWORD,
            database: fastify.config.DB_DATABASE
          }
        });
      }

      fastify.register(require('@kne/fastify-task'), {
        prefix: `${options.prefix}/task`,
        getAuthenticate: getAdminAuthenticate,
        cronTime: options.taskCron,
        maxPollTimes: 40,
        pollInterval: 20 * 1000,
        task: require('./libs/tasks/handlers')(fastify, { name: options.name })
      });

      fastify.register(require('@kne/fastify-tenant'), {
        prefix: `${options.prefix}/tenant`,
        getUserAuthenticate: () => authenticateUser,
        getAdminUserAuthenticate: () => authenticateAdmin,
        dbTableNamePrefix: tablePrefix || 't_',
        getUserModel: options.getUserModel,
        onPermissionChange: payload => fastify.oidc.onPermissionChange(payload),
        syncOrgType: fastify.config.SYNC_ORG_TYPE,
        syncOrgTask: async input => {
          const { tenantId } = input;
          return fastify.task.services.create({
            type: 'sync-org',
            targetId: tenantId,
            targetType: 'tenant',
            runnerType: 'system',
            input
          });
        },
        sendOrgMessage: async ({ tenantId, syncSource, config, touser, msgtype, content }) => {
          return fastify.task.services.executor({
            type: 'sync-org-send-message',
            task: {
              input: {
                tenantId,
                syncSource,
                config,
                touser,
                msgtype,
                content
              }
            }
          });
        }
      });

      require('./libs/utils/org-sync-schedule').bindOrgSyncScheduleRefresh(fastify);

      // 租户邮件模版预览：注入本租户 themeColor，避免预览 header 无主题色
      fastify.register(
        require('fastify-plugin')(async fastify => {
          const mail = fastify.tenant?.services?.mail;
          if (!mail?.templatePreview) {
            return;
          }
          const originalPreview = mail.templatePreview.bind(mail);
          mail.templatePreview = async args => {
            let props = args.props || {};
            if (!props.themeColor && args.tenantId) {
              try {
                const tenant = await fastify.tenant.models.tenant.findByPk(String(args.tenantId), { attributes: ['themeColor'] });
                if (tenant?.themeColor) {
                  props = Object.assign({}, props, { themeColor: tenant.themeColor });
                }
              } catch (e) {
                fastify.log.warn(`mail templatePreview resolve themeColor failed: ${e.message}`);
              }
            }
            return originalPreview(Object.assign({}, args, { props: ensureMailThemeProps(props) }));
          };
        })
      );

      // @fastify/env 7 不再把 .env 写入 process.env，fastify-oidc 的环境变量默认值读不到，需显式传入
      // 显式传入 tenant 开启应用中心宿主租户能力（tenantRole=host），否则无法向子应用同步/获取平台租户
      fastify.register(require('@kne/fastify-oidc'), {
        isMain: true,
        tenant: () => fastify.tenant,
        selfClient: { clientName: 'LeapIn Talent SaaS' },
        dbTableNamePrefix: tablePrefix || 't_',
        origin: fastify.config.ORIGIN,
        keyEncryptionSecret: fastify.config.OIDC_KEY_SECRET,
        appMfa: { audience: fastify.config.OIDC_APP_MFA || 'off' }
      });

      // 统一鉴权门面：account → tenant → oidc 合并。tenantUser 沿用 fastify-tenant 的实现，
      // oidc 版本要求 request.user 且令牌已选租户，MCP 内部调用无法通过；租户 MFA 仍由 oidc 在服务层拦截
      fastify.register(
        require('fastify-plugin')(async fastify => {
          fastify.decorate(
            'authenticate',
            Object.assign({}, fastify.account.authenticate, fastify.tenant.authenticate, fastify.oidc.authenticate, {
              user: authenticateUser,
              tenantUser: fastify.tenant.authenticate.tenantUser
            })
          );
        })
      );

      fastify.register(require('@kne/fastify-aws'), {
        prefix: `${options.prefix}/aws`,
        oss: {
          baseDir: 'ai-talent-saas',
          region: fastify.config.AWS_S3_REGION,
          accessKeyId: fastify.config.AWS_S3_ACCESS_KEY_ID,
          accessKeySecret: fastify.config.AWS_S3_SECRET_ACCESS_KEY,
          bucket: fastify.config.AWS_S3_BUCKET
        },
        ses: {
          region: fastify.config.AWS_SES_REGION,
          accessKeyId: fastify.config.AWS_SES_ACCESS_KEY_ID,
          accessKeySecret: fastify.config.AWS_SES_SECRET_ACCESS_KEY,
          from: fastify.config.AWS_SES_SOURCE_EMAIL
        }
      });

      // 应用中心会连接 PM2 托管子应用进程，默认关闭，仅在作为宿主部署时开启
      if (fastify.config.APP_MANAGER_ENABLED) {
        // 与 fastify-oidc 主 IdP 默认的 mountPath(/oidc)、prefix(/api/oidc) 保持一致
        const oidcOrigin = new URL(fastify.config.ORIGIN).origin;
        const createAppOidc = require('@kne/fastify-app-manager/oidc');
        const createKneHostOptions = require('@kne/fastify-app-manager/host');
        // host 默认钩子用 KVCache 缓存租户上下文（按 request.id）；postgres 已在 task 前注册则复用
        if (!fastify.hasDecorator('KVCache')) {
          fastify.register(require('@kne/fastify-kv-cache'), {
            mode: 'pg',
            namespace: 'app-manager',
            syncDB: true,
            dbTableNamePrefix: tablePrefix || 't_',
            pg: {
              host: fastify.config.DB_HOST,
              port: fastify.config.DB_PORT,
              user: fastify.config.DB_USERNAME,
              password: fastify.config.DB_PASSWORD,
              database: fastify.config.DB_DATABASE
            }
          });
        }
        const appOidc = createAppOidc(fastify, {
          origin: oidcOrigin,
          issuer: `${oidcOrigin}/oidc`,
          serviceAudience: `${oidcOrigin}/api/oidc`
        });
        fastify.register(
          require('@kne/fastify-app-manager'),
          createKneHostOptions(fastify, {
            oidc: appOidc,
            prefix: `${options.prefix}/app-manager`,
            createAuthenticate: () => [fastify.authenticate.user, fastify.authenticate.admin],
            createUserAuthenticate: () => [fastify.authenticate.user],
            dbTableNamePrefix: tablePrefix ? `${tablePrefix}app_manager_` : 't_app_manager_',
            appsRoot: path.resolve(fastify.config.APPS_ROOT || './managed-apps'),
            // 本机与 developer-document 共用 pm2，其应用中心从 4000 分配端口，这里错开
            portMin: 4100,
            migrateBeforeStart: true,
            defaultAppDbConnection: fastify.config.APPS_DB_DATABASE ? 'appManagerApps' : null,
            defaultAppDb: fastify.config.APPS_DB_DATABASE
              ? {
                  dialect: fastify.config.DB_DIALECT,
                  host: fastify.config.DB_HOST,
                  port: fastify.config.DB_PORT,
                  database: fastify.config.APPS_DB_DATABASE,
                  username: fastify.config.DB_USERNAME,
                  password: fastify.config.DB_PASSWORD,
                  logging: false
                }
              : null,
            origin: oidcOrigin
          })
        );
      }
    })
  );

  fastify.register(
    require('fastify-plugin')(async fastify => {
      fastify.register(require('@kne/fastify-namespace'), {
        options,
        name: options.name,
        modules: [
          ['controllers', path.resolve(__dirname, './libs/controllers')],
          ['models', await fastify.sequelize.addModels(path.resolve(__dirname, './libs/models'))],
          ['services', path.resolve(__dirname, './libs/services')],
          ['locale', require('@kne/fastify-intl').loadLocaleDir(path.resolve(__dirname, './libs/locale'))]
        ]
      });
    })
  );

  // 租户成员/组织/托管 snapshot 变更后防抖 reconcile 员工档案（幂等）
  fastify.register(
    require('fastify-plugin')(async fastify => {
      fastify.addHook('onReady', () => {
        if (!fastify.tenant?.onChange || !fastify[options.name]?.services?.employee?.reconcileEmployeesForTenant) {
          return;
        }
        const { createEmployeeReconcileScheduler } = require('./libs/utils/employee-reconcile-scheduler');
        const scheduler = createEmployeeReconcileScheduler({
          reconcile: tenantId => fastify[options.name].services.employee.reconcileEmployeesForTenant(tenantId),
          log: fastify.log
        });
        fastify.tenant.onChange(event => {
          if (!event || !['member', 'org', 'snapshot'].includes(event.type)) {
            return;
          }
          scheduler.schedule(event.tenantId);
        });
      });
    })
  );

  // MCP：须在 sequelize.sync 前注册以纳入模型；菜单依赖 getAdminSetting.mcpEnabled ← !!fastify.mcp
  fastify.register(
    require('fastify-plugin')(async fastify => {
      const tablePrefix = fastify.config.DB_TABLE_PREFIX || null;
      const { authenticate } = fastify;
      await fastify.register(require('@kne/fastify-mcp'), {
        prefix: options.prefix,
        dbTableNamePrefix: tablePrefix ? `${tablePrefix}mcp_` : 't_mcp_',
        serverInfo: { name: 'ai-talent-saas', version: packageJson.version },
        guideMarkdownPath: path.join(__dirname, 'MCP.md'),
        guideRootDir: __dirname,
        authenticateUser: async request => authenticate.user(request),
        authenticateAdmin: async request => {
          await authenticate.user(request);
          await authenticate.admin(request);
        },
        resolveUser: async subjectId => fastify.account.services.user.getUserInstance({ id: subjectId }),
        // call_api invoke 经 inject 调业务接口：发一次性内部 nonce（业务鉴权是 OIDC，不能签业务 JWT）
        createInvokeHeaders: ctx => ({
          [mcpInternalAuth.HEADER_NAME]: mcpInternalAuth.issue(ctx.userInfo)
        })
        // 额外 OpenAPI（如 app-manager 联邦文档）在启动成功后：fastify.mcp.injectOpenApi(doc)
      });
      // 超管密钥：管理台「生成令牌」走 {prefix}/admin/mcp/mcp-keys，插件自带的 /mcp-keys 只能签给当前用户
      require('./libs/utils/mcp-admin-keys').registerMcpAdminKeys(fastify, {
        prefix: options.prefix,
        authenticate: [authenticate.user, authenticate.admin],
        getUserModel: () => fastify.account.models.user
      });
    })
  );

  // 审计：放在各业务插件之后注册，才能识别它们需要跳过 body 的前缀
  fastify.register(
    require('fastify-plugin')(async fastify => {
      const { config } = fastify;
      if (!config.AUDIT_ENABLED) {
        // 页面里固定加载了采集 SDK，这里通知它停止采集
        fastify.get(`${options.prefix}/audit/client-config`, { schema: { hide: true, 'x-mcp-deny': true } }, async () => ({ enabled: false }));
        return;
      }
      const storage = config.AWS_S3_ACCESS_KEY_ID ? { provider: 's3', adapter: () => fastify.aws.services.oss } : config.OSS_ACCESS_KEY_ID && config.OSS_BUCKET ? { provider: 'oss', adapter: () => fastify.aliyun.services.oss } : null;
      await fastify.register(
        audit,
        buildAuditOptions(config, {
          getAuthenticate: () => [fastify.authenticate.user, fastify.authenticate.admin],
          prefix: options.prefix,
          release: appPackageJson.version,
          tablePrefix: config.DB_TABLE_PREFIX || null,
          // 多个环境共用存储桶时分目录存放
          storage: storage && Object.assign(storage, { prefix: `audit/ai-talent-saas/${config.ENV}` })
        })
      );
    })
  );

  fastify.register(
    require('fastify-plugin')(async fastify => {
      await fastify.sequelize.sync();
    })
  );

  // 启动后把应用中心联邦 OpenAPI 注入 MCP 可见文档（catalog / schema）；开放给 Agent 仍须管理台开启
  fastify.register(
    require('fastify-plugin')(async fastify => {
      fastify.addHook('onReady', () => {
        setImmediate(async () => {
          try {
            if (!fastify.mcp?.injectOpenApi || !fastify.appManager?.services?.openApi?.federateRunning) {
              return;
            }
            const { document, apps, errors } = await fastify.appManager.services.openApi.federateRunning();
            const pathCount = Object.keys(document?.paths || {}).length;
            if (pathCount) {
              const result = fastify.mcp.injectOpenApi(document);
              fastify.log.info(`[mcp] injectOpenApi federated apps=${(apps || []).map(item => item.name).join(',') || '-'} paths=${result.pathCount}`);
            }
            (errors || []).forEach(item => {
              fastify.log.warn(`[mcp] federate ${item.name} failed: ${item.error}`);
            });
          } catch (e) {
            fastify.log.warn(`[mcp] inject federated openapi failed: ${e.message}`);
          }
        });
      });
    })
  );

  // 人工面试提醒：按分钟扫描，只有进入提醒窗口的面试才各建一条任务，空扫描不写队列。
  fastify.register(
    require('fastify-plugin')(async fastify => {
      if (!fastify.config.TA_INTERVIEW_REMIND_CRON) {
        return;
      }
      fastify.addHook('onReady', async () => {
        const planModel = fastify.task?.models?.schedulePlan;
        if (planModel) {
          await planModel.update({ status: 'ended', nextRunAt: null, endedAt: new Date(), pausedAt: null, pausedUserId: null }, { where: { type: 'ta-interview-remind', status: ['running', 'paused'] } });
        }
        const taskModel = fastify.task?.models?.task;
        if (taskModel) {
          await taskModel.update({ status: 'canceled' }, { where: { type: 'ta-interview-remind', targetType: 'system', status: ['pending', 'waiting'] } });
        }
      });
      fastify.cron.createJob({
        cronTime: fastify.config.TA_INTERVIEW_REMIND_CRON,
        onTick: async () => {
          try {
            await fastify[options.name].services.taInterview.enqueueDueReminders();
          } catch (e) {
            fastify.log.warn(`TA interview reminder failed: ${e.message}`);
          }
        },
        start: true
      });
    })
  );

  // 未接 app-runtime：手写鉴权 GET /open-api.json（登录用户可读，供 Signature 作用域选择）
  fastify.register(
    require('fastify-plugin')(async fastify => {
      if (typeof fastify.swagger !== 'function' || !fastify.authenticate?.user) {
        fastify.log.warn('open-api.json disabled: need @fastify/swagger and fastify.authenticate.user');
        return;
      }
      fastify.get(
        '/open-api.json',
        {
          onRequest: [async request => fastify.authenticate.user(request)]
        },
        async () => fastify.swagger()
      );
    })
  );

  fastify.register(
    require('fastify-plugin')(async fastify => {
      const getEntry = () => {
        const env = fastify.config.ENV;
        if (env === 'staging') {
          return 'entry.html';
        }

        if (env === 'prod') {
          return 'entry-prod.html';
        }

        return 'index.html';
      };
      fastify.register(require('@fastify/static'), {
        root: path.join(__dirname, './build'), // 静态文件目录
        prefix: '/',
        decorateReply: false,
        index: getEntry()
      });
      fastify.setNotFoundHandler((req, reply) => {
        if (req.method === 'GET') {
          reply.sendFile(getEntry(), { root: path.join(__dirname, './build') });
        }
      });
    })
  );

  fastify.register(require('@kne/fastify-response-data-format'));
};

module.exports = {
  fastify,
  createServer,
  start: () => {
    createServer();
    return fastify.then(() => {
      fastify.listen({ port: fastify.config.PORT, host: '0.0.0.0' }, (err, address) => {
        if (err) throw err;
        console.log(`Server is now listening on ${address}`);
      });
    });
  }
};
