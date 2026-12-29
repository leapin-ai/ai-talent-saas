import AppChildrenRouter from '@kne/app-children-router';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { Navigate } from 'react-router-dom';
import { TENANT_ADMIN_PERMISSIONS } from '../TenantAdmin/constants';
import withLocale from './withLocale';

const TalentAcquisition = createWithRemoteLoader({
  modules: ['components-core:Permissions']
})(
  withLocale(({ remoteModules, baseUrl }) => {
    const [Permissions] = remoteModules;
    const guard = (request, element) => (
      <Permissions request={request} type="error">
        {element}
      </Permissions>
    );
    const modelsOnly = String(baseUrl || '').includes('/ai-interview');
    return (
      <AppChildrenRouter
        baseUrl={baseUrl}
        list={[
          { index: true, element: <Navigate to={`${baseUrl}/${modelsOnly ? 'models' : 'jobs'}`} replace /> },
          { path: 'jobs', title: 'Jobs', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taJobs, element) }, loader: () => import('./Jobs') },
          { path: 'jobs/create', title: 'Jobs/Create', elementProps: { baseUrl, openCreate: true, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taJobs, element) }, loader: () => import('./Jobs') },
          { path: 'jobs/:id/edit', title: 'Jobs/Edit', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taJobs, element) }, loader: () => import('./JobForm') },
          { path: 'jobs/:id', title: 'Jobs/Detail', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taJobs, element) }, loader: () => import('./JobDetail') },
          { path: 'candidates', title: 'Candidates', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taCandidates, element) }, loader: () => import('./Candidates') },
          { path: 'candidates/:id', title: 'Candidates/Detail', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taCandidates, element) }, loader: () => import('./CandidateDetail') },
          { path: 'models', title: 'Models', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taModels, element) }, loader: () => import('./Models') },
          { path: 'models/:id', title: 'Models/Detail', elementProps: { baseUrl, guard: element => guard(TENANT_ADMIN_PERMISSIONS.taModels, element) }, loader: () => import('./ModelDetail') },
          { path: 'insights/hiring-health', title: 'HiringHealth', elementProps: { mode: 'health', guard: element => guard(TENANT_ADMIN_PERMISSIONS.taInsights, element) }, loader: () => import('./ModuleInsights') },
          { path: 'insights/ai-results', title: 'AiResults', elementProps: { mode: 'ai', guard: element => guard(TENANT_ADMIN_PERMISSIONS.taInsights, element) }, loader: () => import('./ModuleInsights') }
        ]}
      />
    );
  })
);

export default TalentAcquisition;
export { default as PublicApply } from './PublicApply';
export { default as PublicInterviewFeedback } from './PublicInterviewFeedback';
