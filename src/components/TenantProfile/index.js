import { createWithRemoteLoader } from '@kne/remote-loader';
import { EditOutlined } from '@ant-design/icons';
import { App, Flex } from 'antd';
import { useIntl } from '@kne/react-intl';
import withLocale from '../../withLocale';
import { buildTenantSelfProfilePayload } from './buildPayload';
import style from './style.module.scss';

const ProfileTrigger = ({ children, menuOpen = true, onOpen, label }) => (
  <div className={`${style.trigger} ${menuOpen ? style.expanded : style.collapsed}`}>
    <div
      className={style.body}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      {children}
    </div>
    <button
      type="button"
      className={style.edit}
      aria-label={label}
      onClick={event => {
        event.stopPropagation();
        onOpen();
      }}
    >
      <EditOutlined />
    </button>
  </div>
);

const ProfileFormInner = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules, descriptionDisabled }) => {
    const [FormInfo] = remoteModules;
    const { formatMessage } = useIntl();
    const { Avatar, Input, TextArea } = FormInfo.fields;
    return (
      <FormInfo
        column={1}
        list={[
          <Flex justify="center">
            <Avatar name="avatar" label={formatMessage({ id: 'app.profileAvatar' })} labelHidden interceptor="photo-string" directory="Avatar" />
          </Flex>,
          <Input name="name" label={formatMessage({ id: 'app.profileName' })} disabled />,
          <Input name="email" label={formatMessage({ id: 'app.profileEmail' })} disabled />,
          <Input name="phone" label={formatMessage({ id: 'app.profilePhone' })} disabled />,
          <TextArea name="description" label={formatMessage({ id: 'app.profileDescription' })} rule="LEN-0-500" disabled={descriptionDisabled} />
        ]}
      />
    );
  })
);

const TenantProfile = createWithRemoteLoader({
  modules: ['components-core:FormInfo@useFormModal', 'components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, tenantUser, reload, children }) => {
    const [useFormModal, usePreset] = remoteModules;
    const formModal = useFormModal();
    const { apis, ajax } = usePreset();
    const { message } = App.useApp();
    const { formatMessage } = useIntl();

    const open = () => {
      if (!tenantUser?.id) {
        return;
      }
      const modalApi = formModal({
        title: formatMessage({ id: 'app.profileEdit' }),
        size: 'small',
        formProps: {
          data: {
            avatar: tenantUser.avatar || '',
            name: tenantUser.name || '',
            email: tenantUser.email || '',
            phone: tenantUser.phone || '',
            description: tenantUser.description || ''
          },
          onSubmit: async data => {
            const { data: resData } = await ajax(
              Object.assign({}, apis.tenant.userSave, {
                data: buildTenantSelfProfilePayload(tenantUser, data)
              })
            );
            if (resData.code !== 0) {
              return;
            }
            message.success(formatMessage({ id: 'app.profileSaveSuccess' }));
            reload && reload();
            modalApi.close();
          }
        },
        children: <ProfileFormInner descriptionDisabled={!!tenantUser.synced} />
      });
    };

    return children({
      open,
      label: formatMessage({ id: 'app.profileEdit' }),
      Trigger: ({ children: triggerChildren, menuOpen }) => (
        <ProfileTrigger menuOpen={menuOpen} onOpen={open} label={formatMessage({ id: 'app.profileEdit' })}>
          {triggerChildren}
        </ProfileTrigger>
      )
    });
  })
);

export const stopProfileTrigger = event => {
  event.stopPropagation();
};

export default TenantProfile;
