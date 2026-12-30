import { useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import withLocale from '../withLocale';
import { useIntl } from '@kne/react-intl';

const ViewEmployeeAction = withLocale(({ data, baseUrl, fetchOptions, getFormInner, apis, options, onSuccess, ...props }) => {
  const { formatMessage } = useIntl();
  const navigate = useNavigate();

  return (
    <Button
      {...props}
      onClick={() => {
        const query = new URLSearchParams({ id: String(data.employee.id) });
        navigate(`${baseUrl}/strategy/employee?${query.toString()}`);
      }}
    >
      {formatMessage({ id: 'employee.viewEmployee' })}
    </Button>
  );
});

export default ViewEmployeeAction;
