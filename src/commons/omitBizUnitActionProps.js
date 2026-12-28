const BIZ_UNIT_ACTION_OMIT_KEYS = ['fetchOptions', 'getFormInner', 'data', 'apis', 'options', 'onSuccess', 'formatMessage'];

const omitBizUnitActionProps = props => {
  const next = Object.assign({}, props);
  BIZ_UNIT_ACTION_OMIT_KEYS.forEach(key => {
    delete next[key];
  });
  return next;
};

export default omitBizUnitActionProps;
