import { Alert } from 'antd';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { createWithRemoteLoader } from '@kne/remote-loader';

const SettingGuide = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(({ remoteModules, children }) => {
  const [usePreset] = remoteModules;
  const { apis } = usePreset();
  const { formatMessage } = useIntl();
  const { data, isComplete } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.setting));
  if (!isComplete) {
    return children;
  }
  if (data?.configured) {
    return children;
  }
  return (
    <>
      <Alert type="warning" showIcon style={{ marginBottom: 16 }} message={formatMessage({ id: 'settingRequired' })} />
      {children}
    </>
  );
});

export default SettingGuide;
