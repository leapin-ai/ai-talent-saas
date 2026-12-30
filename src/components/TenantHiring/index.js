import AppChildrenRouter from '@kne/app-children-router';
import { Page } from '@kne/system-layout';

const TenantHiring = ({ baseUrl }) => {
  return (
    <AppChildrenRouter
      list={[
        {
          index: true,
          title: 'Hiring',
          element: <Page>xxx</Page>
        }
      ]}
    />
  );
};

export default TenantHiring;
