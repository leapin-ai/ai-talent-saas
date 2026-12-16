import React from 'react';
import { preset as fetchPreset } from '@kne/react-fetch';
import { Empty, message } from 'antd';
import { preset as remoteLoaderPreset, loadModule } from '@kne/remote-loader';
import createAjax from '@kne/axios-fetch';
import localStorage from '@kne/local-storage';
import transform from 'lodash/transform';
import loadable from '@loadable/component';
import { getApis } from '@components/Apis';
import { enums as talentEnums } from '@components/EnumLoader';
import ensureSlash from '@kne/ensure-slash';
import cloudUpload from '@kne/cloud-upload';
import TenantUserPlugin, { personalCard, getUserListColumns, enhanceUserData, getUserListActions } from '@components/TenantUserPlugin';
import { OrgFormInner, OrgLeaderFormInner } from '@components/TenantUserPlugin/OrgFormPlugins';
import getUserListBatchActions from '@components/TenantUserPlugin/getUserListBatchActions';
import { normalizeOidcClientLogout, setOidcClient } from './commons/oidcClient';
import PageSpin from './commons/PageSpin';
import './locale/registerRemoteMessages';

window.PUBLIC_URL = window.runtimePublicUrl || process.env.PUBLIC_URL;

const baseApiUrl = window.runtimeApiUrl || '';

const loadOidcConfig = async () => {
  try {
    const response = await fetch(`${baseApiUrl.replace(/\/+$/, '')}/api/oidc/config`);
    const body = await response.json();
    return body && Object.prototype.hasOwnProperty.call(body, 'code') && Object.prototype.hasOwnProperty.call(body, 'data') ? body.data : body;
  } catch (e) {
    console.error(e);
    return null;
  }
};

const loadCapabilities = async () => {
  try {
    const response = await fetch(`${baseApiUrl.replace(/\/+$/, '')}/api/v1/capabilities`);
    const body = await response.json();
    return Object.assign({}, body?.data);
  } catch (e) {
    console.error(e);
    return {};
  }
};

export const globalInit = async () => {
  const registry = {
    url: 'https://cdn.leapin-ai.com',
    tpl: '{{url}}/components/@kne-components/{{remote}}/{{version}}/build'
  };

  const componentsCoreRemote = {
    ...registry,
    //url: 'http://localhost:3001',
    //tpl: '{{url}}',
    remote: 'components-core',
    defaultVersion: '0.7.17'
  };
  remoteLoaderPreset({
    fallback: null,
    error: <Empty description="Failed to load remote module" />,
    remotes: {
      default: componentsCoreRemote,
      'components-core': componentsCoreRemote,
      'components-iconfont': {
        ...registry,
        remote: 'components-iconfont',
        defaultVersion: '0.3.3'
      },
      'components-file-manager': {
        ...registry,
        remote: 'components-file-manager',
        defaultVersion: '0.1.16'
      },
      'components-admin': {
        ...registry,
        //url: 'http://localhost:3016',
        //tpl: '{{url}}',
        remote: 'components-admin',
        // 1.1.175：UserList batchActions（企微消息 + 宿主 getUserListBatchActions）；1.1.174 含 Org 插件
        defaultVersion: '1.1.175'
      },
      'components-thirdparty': {
        ...registry,
        //url: 'http://localhost:3015',
        //tpl: '{{url}}',
        remote: 'components-thirdparty',
        defaultVersion: '0.1.80'
      },
      'components-app-manager': {
        ...registry,
        //url: 'http://localhost:3012',
        //tpl: '{{url}}',
        remote: 'components-app-manager',
        defaultVersion: '0.1.11'
      },
      // AI 面试远程组件：url/version 由租户设置在运行时 applyAiInterviewRemote 写入
      'ai-interview-flowup': {
        remote: 'ai-interview-flowup',
        url: '',
        tpl: '{{url}}',
        defaultVersion: ''
      },
      'fastify-app':
        process.env.NODE_ENV === 'development'
          ? {
              remote: 'fastify-app',
              url: '/',
              tpl: '{{url}}'
            }
          : {
              ...registry,
              remote: 'fastify-app',
              defaultVersion: process.env.DEFAULT_VERSION
            }
    }
  });

  const { default: createOidcClient } = await loadModule('components-admin:Oidc@createOidcClient');
  // 部署在应用中心时以 central 模式运行，issuer / clientId / audience 由宿主注入到服务端环境变量，只能从服务端配置接口读取
  const [oidcConfig, capabilities] = await Promise.all([loadOidcConfig(), loadCapabilities()]);
  const oidcClient = normalizeOidcClientLogout(
    createOidcClient({
      issuer: oidcConfig?.issuer || window.runtimeOidcIssuer || `${window.location.origin}/oidc`,
      clientId: oidcConfig?.clientId || window.runtimeOidcClientId || 'oidc-spa',
      resource: oidcConfig?.audience || window.runtimeOidcResource || `${window.location.origin}/api`
    })
  );
  setOidcClient(oidcClient);

  const ajax = createAjax({
    baseURL: baseApiUrl,
    errorHandler: error => message.error(error),
    getDefaultHeaders: () => {
      return {
        'X-User-Locale': localStorage.getItem('X-User-Locale')
      };
    },
    registerInterceptors: interceptors => oidcClient.registerInterceptors(interceptors)
  });

  fetchPreset({
    ajax,
    loading: <PageSpin delay={500} />,
    error: null,
    empty: <Empty />,
    transformResponse: response => {
      const { data } = response;
      response.data = {
        code: data.code === 0 ? 200 : data.code,
        msg: data.msg,
        results: data.data
      };
      return response;
    }
  });

  const safeLoadApis = async name => {
    try {
      return await loadModule(name).then(({ default: defaultModule }) => defaultModule);
    } catch (e) {
      console.error(e, name);
      return () => {
        return {};
      };
    }
  };
  const remoteApis = await (async () => {
    const input = Object.assign(
      {
        fileManager: 'components-file-manager:Apis@getApis'
      },
      capabilities.appManager ? { appManager: 'components-app-manager:Apis@getApis' } : {}
    );

    const remoteApiKeys = Object.keys(input);
    return transform(
      await Promise.all(remoteApiKeys.map(name => safeLoadApis(Array.isArray(input[name]) ? input[name][0] : input[name]))),
      (result, value, index) => {
        const name = remoteApiKeys[index];
        result[name] = value(input[name][1]);
      },
      {}
    );
  })();
  const getAccountApis = await safeLoadApis('components-admin:Apis@getApis');
  const talentApis = getApis();

  const enums = Object.assign({}, await safeLoadApis('components-admin:Task@enums'), await safeLoadApis('components-admin:MessageManger@enums'), talentEnums);

  // MCP 安装弹窗 buildMcpUrl 依赖绝对 api 根；同源部署时 baseApiUrl 常为空，用当前 origin 补全
  const resolvedApiOrigin = String(baseApiUrl || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
  const apiUrl = resolvedApiOrigin ? `${resolvedApiOrigin}/api/v1` : '/api/v1';

  const uploadByForm = ({ file, path }) =>
    ajax.postForm({
      url: '/api/v1/static/upload',
      params: path ? { path } : undefined,
      data: { file }
    });

  const uploadByCloud = ({ file, path, type, namespace, language, onProgress }) =>
    cloudUpload({
      file,
      path,
      type,
      namespace,
      language,
      onProgress,
      prepare: async payload => {
        const response = await ajax({
          url: '/api/v1/static/upload-direct/prepare',
          method: 'POST',
          data: payload
        });
        const body = response && response.data;
        if (!body || body.code !== 0) {
          throw new Error((body && body.msg) || '签发上传失败');
        }
        return body.data;
      },
      complete: payload =>
        ajax({
          url: '/api/v1/static/upload-direct/complete',
          method: 'POST',
          data: payload
        })
    });

  const uploadFile = process.env.NODE_ENV === 'development' ? uploadByForm : uploadByCloud;

  return {
    ajax,
    apiUrl,
    oidc: oidcClient,
    oidcMode: oidcConfig?.mode,
    capabilities,
    getUserAccessToken: () => oidcClient.getTokenSet()?.accessToken || null,
    staticUrl: baseApiUrl,
    enums: Object.assign({}, enums),
    plugins: {
      admin: {
        tenant: {
          appendSettingMenus: [
            {
              key: 'ai-interview',
              label: 'AI面试设置',
              component: loadable(() => import('@components/TalentReviewSetting'))
            },
            // 超级管理员配置各租户的应用展示方式（左菜单 / 应用中心），追加在设置菜单末尾
            {
              key: 'app-display',
              label: '应用展示方式',
              component: loadable(() => import('@components/Admin/AppDisplaySetting'))
            }
          ],
          appendTabDetails: [
            {
              key: 'readiness-issues',
              tab: '就绪纠错反馈',
              // 插在「用户列表」之后、「设置」之前
              index: 4,
              component: loadable(() => import('@components/Admin/ReadinessIssues'))
            },
            {
              key: 'readiness-flow',
              tab: '就绪度流程',
              // 紧跟「就绪纠错反馈」之后、「设置」之前
              index: 5,
              component: loadable(() => import('@components/Admin/ReadinessFlowTab'))
            },
            {
              key: 'training-plan-ref',
              tab: '培训计划参考',
              // 紧跟「就绪度流程」之后、「设置」之前。暂不对租户端开放
              index: 6,
              component: loadable(() => import('@components/Admin/TrainingPlanRefTab'))
            }
          ]
        }
      },
      tenant: {
        getUserListActions
      },
      tenantAdmin: {
        UserFormInner: TenantUserPlugin,
        OrgFormInner,
        OrgLeaderFormInner,
        getUserListColumns,
        getUserListBatchActions,
        personalCard,
        enhanceUserData,
        getUserApis: ({ tenantId, apis }) => {
          const positionList = apis.talentSaas?.tenantAdmin?.position?.list;
          const positionCreate = apis.talentSaas?.tenantAdmin?.position?.create;
          const positionDetail = apis.talentSaas?.tenantAdmin?.position?.detail || apis.talentSaas?.tenant?.position?.detail;
          const userList = apis.talentSaas?.tenantAdmin?.userList;
          const result = {};
          if (userList) {
            result.list = Object.assign({}, userList, {
              params: Object.assign({ tenantId }, userList.params || {})
            });
          }
          if (positionList) {
            result.positionList = Object.assign({}, positionList, {
              params: Object.assign({ tenantId, perPage: 500, currentPage: 1 }, positionList.params || {})
            });
          }
          if (positionCreate) {
            result.positionCreate = Object.assign({}, positionCreate, {
              data: Object.assign({ tenantId }, positionCreate.data || {})
            });
          }
          if (positionDetail) {
            result.positionDetail = Object.assign({}, positionDetail, {
              params: Object.assign({ tenantId }, positionDetail.params || {})
            });
          }
          return result;
        }
      }
    },
    apis: Object.assign({}, getAccountApis(), remoteApis, talentApis, {
      admin: Object.assign({}, getAccountApis().admin, {
        trainingPlanRef: talentApis.talentSaas.platformAdmin.trainingPlanRef
      }),
      tenant: Object.assign({}, getAccountApis().tenant, talentApis.tenant, {
        parseJoinToken: {
          url: '/api/v1/tenant-extra/parse-join-token',
          method: 'POST'
        }
      }),
      file: {
        contentWindowUrl: 'https://cdn.leapin-ai.com/components/@kne/iframe-resizer/0.1.3/dist/contentWindow.js',
        pdfjsUrl: 'https://cdn.leapin-ai.com/components/pdfjs-dist/5.4.296',
        getUrl: {
          url: `/api/v1/static/file-url/{id}`,
          paramsType: 'urlParams',
          ignoreSuccessState: true
        },
        uploadForEditor: options => {
          return uploadFile(options).then(response => {
            if (response.data.code === 0) {
              response.data.data = `${ensureSlash(baseApiUrl)}/api/v1/static/file-id/${response.data.data.id}`;
            }
            return response;
          });
        },
        upload: options => uploadFile(options)
      }
    }),
    themeToken: {
      colorPrimary: '#4183F0'
    }
  };
};

/** 按租户 AI 面试设置写入 remote-loader remotes，供 ai-interview-flowup:* 正常加载 */
export const applyAiInterviewRemote = ({ cdnUrl, version } = {}) => {
  const url = String(cdnUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/remoteEntry\.js$/i, '');
  const defaultVersion = String(version || '').trim();
  if (!url || !defaultVersion) {
    return false;
  }
  remoteLoaderPreset({
    remotes: {
      'ai-interview-flowup': {
        remote: 'ai-interview-flowup',
        url,
        tpl: '{{url}}',
        defaultVersion
      }
    }
  });
  return true;
};
