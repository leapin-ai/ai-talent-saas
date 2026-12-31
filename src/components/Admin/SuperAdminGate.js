import { useRef } from 'react';
import Fetch from '@kne/react-fetch';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { Button, Result, Space } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useIntl } from '@kne/react-intl';
import withLocale from '../../withLocale';
import { getOidcClient } from '../../commons/oidcClient';
import PageSpin from '../../commons/PageSpin';

const AUTH_PENDING_CODES = new Set([401, 40301, 40302, 40303]);

const SuperAdminGate = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, children, tenantHome = '/tenant' }) => {
    const [usePreset] = remoteModules;
    const { apis } = usePreset();
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const pendingAuthRef = useRef(false);

    return (
      <Fetch
        cache="super-admin-info"
        {...Object.assign({}, apis.admin.getSuperAdminInfo)}
        options={{ showError: false }}
        loading={<PageSpin />}
        onRequestError={errors => {
          pendingAuthRef.current = AUTH_PENDING_CODES.has(Number(errors?.[0]?.responseData?.code));
        }}
        error={msg => {
          if (pendingAuthRef.current) {
            return <PageSpin />;
          }
          return (
            <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, boxSizing: 'border-box' }}>
              <Result
                status="403"
                title={formatMessage({ id: 'app.adminForbiddenTitle' })}
                subTitle={msg || formatMessage({ id: 'app.adminForbiddenDesc' })}
                extra={
                  <Space wrap>
                    <Button type="primary" onClick={() => navigate(tenantHome)}>
                      {formatMessage({ id: 'app.adminForbiddenBackTenant' })}
                    </Button>
                    <Button
                      onClick={() => {
                        getOidcClient()?.restartLogin({
                          returnTo: `${window.location.pathname}${window.location.search}`
                        });
                      }}
                    >
                      {formatMessage({ id: 'app.adminForbiddenRelogin' })}
                    </Button>
                  </Space>
                }
              />
            </div>
          );
        }}
        render={() => children}
      />
    );
  })
);

export default SuperAdminGate;
