import { useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import withLocale from '../withLocale';
import { useIntl } from '@kne/react-intl';
import { isMobile } from '@kne/system-layout';
import classnames from 'classnames';
import { MdExpandLess, MdExpandMore } from 'react-icons/md';
import RoleContentField from './RoleContentField';
import JobTitleField from './JobTitleField';
import { buildDetailsFields } from './detailsFields';
import style from './baseFormInner.module.scss';
import '@kne/pay-details/dist/index.css';

const buildContentSections = ({ FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData }) => {
  const { TextArea } = FormInfo.fields;
  const jobTitle = formModal != null ? [<JobTitleField key="jobTitle" FormInfo={FormInfo} formModal={formModal} apis={apis} isEdit={isEdit} ajax={ajax} recordData={recordData} basicsInline />] : [];
  const details = buildDetailsFields({ FormInfo, apis, formatMessage, mobile, required: true, orgInterceptor: false });
  const [orgField, ...detailRest] = details;
  const descriptionField = <RoleContentField key="description" FormInfo={FormInfo} Field={TextArea} name="description" label={formatMessage({ id: 'position.description' })} rule="REQ LEN-0-2000" maxLength={2000} showAiButton block />;
  const trailingContentFields = [
    <RoleContentField key="requirement" FormInfo={FormInfo} Field={TextArea} name="requirement" label={formatMessage({ id: 'position.requirement' })} rule="LEN-0-2000" maxLength={2000} showAiButton block />,
    <RoleContentField key="developmentGoal" FormInfo={FormInfo} Field={TextArea} name="developmentGoal" label={formatMessage({ id: 'position.developmentGoal' })} rule="LEN-0-2000" showCounter={false} block />
  ];

  const primary = [...jobTitle, ...(orgField ? [orgField] : []), descriptionField];
  const extras = [...detailRest, ...trailingContentFields];
  return { primary, extras };
};

const buildFieldList = ({ variant, FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData }) => {
  const { TextArea } = FormInfo.fields;
  const detailsFields = buildDetailsFields({ FormInfo, apis, formatMessage, mobile });

  const descriptionField = <RoleContentField key="description" FormInfo={FormInfo} Field={TextArea} name="description" label={formatMessage({ id: 'position.description' })} rule="REQ LEN-0-2000" maxLength={2000} showAiButton block />;
  const trailingContentFields = [
    <RoleContentField key="requirement" FormInfo={FormInfo} Field={TextArea} name="requirement" label={formatMessage({ id: 'position.requirement' })} rule="LEN-0-2000" maxLength={2000} showAiButton block />,
    <RoleContentField key="developmentGoal" FormInfo={FormInfo} Field={TextArea} name="developmentGoal" label={formatMessage({ id: 'position.developmentGoal' })} rule="LEN-0-2000" showCounter={false} block />
  ];

  const withDescriptionAfterOrg = fields => {
    const [orgField, ...rest] = fields;
    return orgField ? [orgField, descriptionField, ...rest] : [descriptionField, ...rest];
  };

  if (variant === 'details' || variant === 'basic') {
    return detailsFields;
  }
  if (variant === 'content') {
    const { primary, extras } = buildContentSections({ FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData });
    return [...primary, ...extras];
  }
  return [...withDescriptionAfterOrg(detailsFields), ...trailingContentFields];
};

const BaseFormInner = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules, apis, variant = 'full', formModal, isEdit, ajax, recordData, collapseAfterDescription = false, ...props }) => {
    const [FormInfo] = remoteModules;
    const { formatMessage } = useIntl();
    const mobile = isMobile();
    const [moreOpen, setMoreOpen] = useState(false);

    if (variant === 'content' && collapseAfterDescription) {
      const { primary, extras } = buildContentSections({ FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData });
      return (
        <>
          <FormInfo {...props} column={1} list={primary} />
          <div className={style['more-row']}>
            <button type="button" className={style['more-btn']} onClick={() => setMoreOpen(open => !open)} aria-expanded={moreOpen}>
              <span>{formatMessage({ id: moreOpen ? 'position.formCollapse' : 'position.formMore' })}</span>
              {moreOpen ? <MdExpandLess size={18} aria-hidden="true" /> : <MdExpandMore size={18} aria-hidden="true" />}
            </button>
          </div>
          <div className={classnames(!moreOpen && style['details-hidden'])} aria-hidden={!moreOpen}>
            <FormInfo {...props} column={1} list={extras} />
          </div>
        </>
      );
    }

    const list = buildFieldList({ variant, FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData });
    return <FormInfo {...props} column={1} list={list} />;
  })
);

export default BaseFormInner;
