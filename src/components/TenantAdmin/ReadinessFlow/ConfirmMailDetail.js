import { Alert, Flex, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';

/** 确认邮件发送记录详情（主题、收件人、发送结果、目标问卷、是否确认） */
const ConfirmMailDetail = createWithRemoteLoader({
  modules: ['components-core:InfoPage', 'components-core:InfoPage@TableView']
})(
  withLocale(({ remoteModules, mail, persons = [], roleName = '' }) => {
    const [InfoPage, TableView] = remoteModules;
    const { formatMessage } = useIntl();
    const t = (id, values) => formatMessage({ id: `tenantAdmin.readiness.${id}` }, values);
    const result = mail?.result || {};
    const sent = Array.isArray(result.sent) ? result.sent : [];
    const failed = Array.isArray(result.failed) ? result.failed : [];
    const targets = Array.isArray(result.targets) ? result.targets : [];
    const personNameOf = personId => persons.find(person => String(person.id) === String(personId))?.name || '';

    let statusTag = (
      <Tag bordered={false} color="default">
        {t('notConfirmed')}
      </Tag>
    );
    if (mail?.confirmed) {
      statusTag = (
        <Tag bordered={false} color="success">
          {`${t('confirmed')}${mail.confirmedAt ? ` · ${dayjs(mail.confirmedAt).format('YYYY-MM-DD HH:mm')}` : ''}`}
        </Tag>
      );
    } else if (mail?.rejected) {
      statusTag = (
        <Tag bordered={false} color="warning">
          {t('mailRejected')}
        </Tag>
      );
    }

    return (
      <Flex vertical gap={12}>
        <Alert type={failed.length ? 'warning' : sent.length ? 'success' : 'info'} showIcon message={`${t('sentCount', { count: sent.length })}${failed.length ? ` / ${t('failedCount', { count: failed.length })}` : ''}`} />
        <InfoPage>
          <InfoPage.Part title={t('confirmMailDetailBasic')}>
            <TableView
              rowKey="field"
              dataSource={[
                { field: 'subject', label: t('confirmMailSubject'), value: mail?.subject || '—' },
                { field: 'recipients', label: t('recipients'), value: (mail?.recipients || []).join('、') || '—' },
                { field: 'sentAt', label: t('sentAt'), value: mail?.createdAt ? dayjs(mail.createdAt).format('YYYY-MM-DD HH:mm') : '—' },
                { field: 'status', label: t('confirmStatus'), value: statusTag }
              ]}
              columns={[
                { name: 'label', title: t('confirmMailField'), width: 140 },
                {
                  name: 'value',
                  title: t('confirmMailValue'),
                  getValueOf: item => (typeof item.value === 'string' ? <Typography.Text>{item.value}</Typography.Text> : item.value)
                }
              ]}
            />
          </InfoPage.Part>
          {targets.length ? (
            <InfoPage.Part title={t('confirmMailTargets')}>
              <TableView
                rowKey={(item, index) => `${item.kind}-${item.personId || ''}-${item.questionnaireVersion || ''}-${index}`}
                dataSource={targets}
                columns={[
                  { name: 'kind', title: t('kindLabel'), getValueOf: item => t(`kind.${item.kind}`) },
                  {
                    name: 'who',
                    title: t('confirmMailTargetWho'),
                    getValueOf: item => personNameOf(item.personId) || roleName || '—'
                  },
                  {
                    name: 'version',
                    title: t('confirmMailQuestionnaireVersion'),
                    getValueOf: item => (item.questionnaireVersion != null ? `v${item.questionnaireVersion}` : '—')
                  }
                ]}
              />
            </InfoPage.Part>
          ) : null}
          {failed.length ? (
            <InfoPage.Part title={t('sendFailed')}>
              <TableView
                rowKey={item => item.email || item.reason}
                dataSource={failed}
                columns={[
                  { name: 'email', title: 'Email', getValueOf: item => item.email || '—' },
                  { name: 'reason', title: t('reason'), getValueOf: item => item.reason || '—' }
                ]}
              />
            </InfoPage.Part>
          ) : null}
          {mail?.rejected && (mail.rejectComment || mail.rejectedByEmail) ? (
            <InfoPage.Part title={t('mailRejected')}>
              <TableView
                rowKey="field"
                dataSource={[
                  mail.rejectedByEmail ? { field: 'by', label: t('result.rejectedBy'), value: mail.rejectedByEmail } : null,
                  { field: 'comment', label: t('result.rejectComment'), value: mail.rejectComment || t('rejectCommentEmpty') }
                ].filter(Boolean)}
                columns={[
                  { name: 'label', title: t('confirmMailField'), width: 140 },
                  { name: 'value', title: t('confirmMailValue') }
                ]}
              />
            </InfoPage.Part>
          ) : null}
        </InfoPage>
      </Flex>
    );
  })
);

export default ConfirmMailDetail;
