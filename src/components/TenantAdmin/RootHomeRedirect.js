import { Navigate } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';

/** 站点根路径 /：进入租户区，具体落地页由 TenantAdmin Layout 按当前模块权限决定 */
const RootHomeRedirect = createWithRemoteLoader({
  modules: ['components-admin:Tenant@Authenticate']
})(({ remoteModules, baseUrl = '' }) => {
  const [Authenticate] = remoteModules;
  const prefix = String(baseUrl || '').replace(/\/+$/, '');
  const to = `${prefix}/tenant`.replace(/\/{2,}/g, '/') || '/tenant';
  return <Authenticate>{() => <Navigate to={to} replace />}</Authenticate>;
});

export default RootHomeRedirect;
