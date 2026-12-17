import { createWithRemoteLoader } from '@kne/remote-loader';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';

const FormInner = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules, tagsApi }) => {
    const [FormInfo] = remoteModules;
    const { Input, TextArea, SuperSelect } = FormInfo.fields;
    const { formatMessage } = useIntl();

    return (
      <FormInfo
        column={1}
        list={[
          <Input name="title" label={formatMessage({ id: 'trainingPlanRef.title' })} rule="REQ LEN-0-200" />,
          <TextArea name="summary" label={formatMessage({ id: 'trainingPlanRef.summary' })} block rule="LEN-0-5000" />,
          <SuperSelect
            name="tags"
            label={formatMessage({ id: 'trainingPlanRef.tags' })}
            interceptor="array-output-value"
            valueKey="id"
            labelKey="id"
            placeholder={formatMessage({ id: 'trainingPlanRef.tagsPlaceholder' })}
            searchPlaceholder={formatMessage({ id: 'trainingPlanRef.tagsSearch' })}
            empty={formatMessage({ id: 'trainingPlanRef.tagsEmpty' })}
            getSearchProps={searchProps => searchProps || {}}
            api={{
              // 列出该租户已有标签（含导入的分类）；输入的名称不在其中时，排在最前可直接新建
              loader: async ({ data }) => {
                const text = String((data && data.searchText) || '').trim();
                const existing = tagsApi ? await tagsApi.loader({ params: text ? { keyword: text } : {} }) : [];
                const all = (Array.isArray(existing) ? existing : []).map(tag => ({ id: tag }));
                if (text && !all.some(item => item.id.toLowerCase() === text.toLowerCase())) {
                  all.unshift({ id: text, description: formatMessage({ id: 'trainingPlanRef.tagsCreate' }) });
                }
                const perPage = Number(data && data.perPage) || 20;
                const currentPage = Number(data && data.currentPage) || 1;
                return {
                  pageData: all.slice(perPage * (currentPage - 1), perPage * currentPage),
                  totalCount: all.length
                };
              }
            }}
          />,
          <Input name="url" label={formatMessage({ id: 'trainingPlanRef.url' })} rule="REQ LEN-0-2000" />
        ]}
      />
    );
  })
);

export default FormInner;
