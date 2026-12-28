export const jobIdOf = value => (value && typeof value === 'object' ? value.id || value.value : value);

export const activeJobField = ({ FormInfo, formatMessage, api, disabled }) => {
  const { SuperSelect } = FormInfo.fields;
  return (
    <SuperSelect
      name="jobId"
      label={formatMessage({ id: 'inviteJob' })}
      placeholder={formatMessage({ id: 'inviteJobPlaceholder' })}
      rule="REQ"
      disabled={disabled}
      single
      block
      labelKey="name"
      valueKey="id"
      interceptor="object-output-value"
      api={Object.assign({}, api, { params: { filter: { status: 'active' } } })}
      getSearchProps={({ searchText }) => ({ filter: Object.assign({ status: 'active' }, searchText ? { keyword: searchText } : {}) })}
      dataFormat={data => ({
        list: (data.pageData || []).map(item => Object.assign({}, item, { description: [item.department, item.location].filter(Boolean).join(' · ') || null })),
        total: data.totalCount
      })}
      pagination={{ paramsType: 'params' }}
    />
  );
};
