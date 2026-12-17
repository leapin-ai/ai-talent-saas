import { useMemo, useState } from 'react';
import { App } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from './withLocale';
import getColumns from './getColumns';
import FormInner from './FormInner';
import ImportModal from './ImportModal';

const toTagList = tags => {
  const list = Array.isArray(tags) ? tags : tags ? [tags] : [];
  return list
    .map(item => (item && typeof item === 'object' ? item.value || item.id || item.label || '' : item))
    .map(item => String(item || '').trim())
    .filter(Boolean);
};

const bindTenantApis = (source, tenantId, ajax) => {
  const id = String(tenantId || '');
  const bind = api => {
    if (!api || !id) {
      return null;
    }
    return Object.assign({}, api, {
      params: Object.assign({ tenantId: id }, api.params || {}),
      loader: async config => {
        const method = String((config && config.method) || api.method || 'GET').toUpperCase();
        const next = Object.assign({}, api, config, {
          params: Object.assign({}, api.params, config && config.params, { tenantId: id })
        });
        if (method !== 'GET' && method !== 'HEAD') {
          const body = config && config.data && typeof config.data === 'object' ? config.data : {};
          next.data = Object.assign({ tenantId: id }, body);
        }
        delete next.loader;
        const { data: resData } = await ajax(next);
        if (!resData || resData.code !== 0) {
          throw new Error((resData && resData.msg) || '请求失败');
        }
        return resData.data;
      }
    });
  };
  return {
    list: bind(source.list),
    tags: bind(source.tags),
    detail: bind(source.detail),
    create: bind(source.create),
    save: bind(source.save),
    remove: bind(source.remove),
    importPreview: bind(source.importPreview),
    importBatch: bind(source.importBatch)
  };
};

const TrainingPlanRef = createWithRemoteLoader({
  modules: ['components-admin:BizUnit', 'components-admin:BizUnit@TablePageRender', 'components-core:Global@usePreset', 'components-core:FormInfo@useFormModal']
})(
  withLocale(({ remoteModules, adminTenantId }) => {
    const [BizUnit, TablePageRender, usePreset, useFormModal] = remoteModules;
    const { apis: presetApis, ajax } = usePreset();
    const formModal = useFormModal();
    const { message } = App.useApp();
    const { formatMessage } = useIntl();
    const [listKey, setListKey] = useState(0);
    const [importOpen, setImportOpen] = useState(false);

    const apis = useMemo(() => {
      const source = presetApis?.admin?.trainingPlanRef || {};
      return bindTenantApis(source, adminTenantId, ajax);
    }, [adminTenantId, ajax, presetApis]);

    const bizApis = useMemo(() => {
      const next = Object.assign({}, apis);
      delete next.create;
      return next;
    }, [apis]);

    if (!adminTenantId) {
      return null;
    }

    const bizName = formatMessage({ id: 'trainingPlanRef.bizName' });
    const openCreate = () => {
      formModal({
        title: formatMessage({ id: 'trainingPlanRef.addTitle' }, { bizName }),
        size: 'small',
        formProps: {
          onSubmit: async formData => {
            const data = Object.assign({ tenantId: String(adminTenantId) }, formData, {
              tags: toTagList(formData.tags)
            });
            const { data: resData } = await ajax(Object.assign({}, apis.create, { data }));
            if (!resData || resData.code !== 0) {
              return false;
            }
            message.success(formatMessage({ id: 'trainingPlanRef.addSuccess' }, { bizName }));
            setListKey(key => key + 1);
          }
        },
        children: <FormInner tagsApi={apis.tags} />
      });
    };

    return (
      <>
        <BizUnit
          key={listKey}
          isNext
          name="training-plan-ref"
          apis={bizApis}
          getColumns={() => getColumns({ formatMessage })}
          getFormInner={() => <FormInner tagsApi={apis.tags} />}
          options={{
            bizName,
            keywordFilterName: 'keyword',
            keywordFilterLabel: formatMessage({ id: 'trainingPlanRef.keywordFilter' }),
            mapFilterValue: (value, getFilterValue) => ({
              filter: Object.assign({}, getFilterValue(value))
            }),
            tableProps: {
              rowKey: 'id',
              pagination: { pageSize: 20 },
              buttonGroup: {
                showLength: 1,
                list: [
                  {
                    type: 'primary',
                    icon: <UploadOutlined />,
                    children: formatMessage({ id: 'trainingPlanRef.import.action' }),
                    onClick: () => setImportOpen(true)
                  },
                  {
                    children: formatMessage({ id: 'trainingPlanRef.add' }),
                    onClick: openCreate
                  }
                ]
              }
            },
            saveData: data =>
              Object.assign({ tenantId: String(adminTenantId) }, data, {
                tags: toTagList(data.tags)
              })
          }}
        >
          {renderProps => <TablePageRender {...renderProps} withPage={false} />}
        </BizUnit>
        {importOpen ? (
          <ImportModal
            apis={apis}
            onCancel={() => setImportOpen(false)}
            onSuccess={() => {
              setListKey(key => key + 1);
            }}
          />
        ) : null}
      </>
    );
  })
);

export default TrainingPlanRef;
