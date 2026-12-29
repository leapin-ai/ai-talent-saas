import { useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { Button, Select } from 'antd';
import { ArrowLeftOutlined, FileTextOutlined, PaperClipOutlined, PlusOutlined } from '@ant-design/icons';
import { FileInput } from '@kne/react-file';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { useIsMobile } from '@kne/responsive-utils';
import { fileIdOf } from './constants';
import MailSubject from './MailSubjectField';
import { fillOfferHtml, loadOfferDefaults } from './offerDefaults';
import { OFFER_FIELDS, OFFER_GROUPS, offerPlaceholders } from './offerFields';
import withLocale from './withLocale';
import style from './style.module.scss';

const MAX_LIVE_MB = 50;

const languageOf = locale => (String(locale || '').startsWith('en') ? 'en-US' : 'zh-CN');

/** 编辑器新建 Offer 模版：邮件编辑器编辑，服务端保存为 .live 文件 */
const OfferTemplateFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-thirdparty:TemplateEditor']
})(
  withLocale(({ remoteModules, starter, application }) => {
    const [FormInfo, TemplateEditor] = remoteModules;
    const { Input } = FormInfo.fields;
    const { formData } = FormInfo.useFormContext();
    const { formatMessage } = useIntl();
    const variables = useMemo(
      () => [
        { name: 'candidateName', label: formatMessage({ id: 'mailVarCandidate' }) },
        { name: 'jobName', label: formatMessage({ id: 'mailVarJob' }) },
        { name: 'companyName', label: formatMessage({ id: 'mailVarCompany' }) },
        { name: 'logoUrl', label: formatMessage({ id: 'offerVarLogo' }) },
        ...OFFER_FIELDS.map(({ name, label }) => ({ name, label: formatMessage({ id: label }) }))
      ],
      [formatMessage]
    );
    const previewData = useMemo(
      () => ({
        candidateName: application.taCandidate?.name || '',
        jobName: application.taJob?.name || '',
        companyName: starter.companyName || '',
        logoUrl: starter.logoUrl || '',
        themeColor: starter.themeColor,
        ...offerPlaceholders(formatMessage)
      }),
      [application, starter, formatMessage]
    );
    return (
      <div className={style.mailEditor}>
        <div className={style.wizardHint}>{formatMessage({ id: 'offerTemplateHint' })}</div>
        <FormInfo
          column={1}
          list={[
            <Input key="name" name="name" label={formatMessage({ id: 'offerTemplateName' })} rule="REQ LEN-0-50" />,
            <MailSubject key="subject" name="subject" label={formatMessage({ id: 'mailSubject' })} rule="REQ LEN-0-500" variables={variables} />,
            <TemplateEditor key="html" name="html" label={formatMessage({ id: 'mailBody' })} rule="REQ" variables={variables} previewData={previewData} subject={formData?.subject} loop={false} height={360} />
          ]}
        />
      </div>
    );
  })
);

/** 按内容高度完整显示，由外层滚动；沙箱不允许脚本，同源仅用于读取高度 */
const OfferDocument = ({ title, html }) => {
  const [height, setHeight] = useState(600);
  return (
    <iframe
      title={title}
      sandbox="allow-same-origin"
      scrolling="no"
      srcDoc={html}
      style={{ height }}
      onLoad={e => {
        const { body } = e.currentTarget.contentDocument;
        setHeight(Math.ceil(body.getBoundingClientRect().height) + 16);
      }}
    />
  );
};

/** 新建时先从默认模版里选；selection.current 为选中的模版，提交时读取 */
const OfferDefaultPicker = withLocale(({ starter, application, selection, onWrite }) => {
  const { formatMessage, locale } = useIntl();
  const language = languageOf(locale);
  const [state, setState] = useState({ list: null, failed: false });
  const [viewing, setViewing] = useState(false);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    let active = true;
    loadOfferDefaults(language)
      .then(list => active && setState({ list, failed: false }))
      .catch(e => {
        console.error(e);
        if (active) setState({ list: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [language]);
  const list = state.list || [];
  const current = list.find(item => item.filename === picked) || list[0] || null;
  selection.current = current;
  const pages = useMemo(() => {
    const values = {
      candidateName: application.taCandidate?.name,
      jobName: application.taJob?.name,
      ...offerPlaceholders(formatMessage),
      companyName: starter.companyName,
      logoUrl: starter.logoUrl,
      themeColor: starter.themeColor || '#4183F0'
    };
    return Object.fromEntries((state.list || []).map(item => [item.filename, fillOfferHtml(item.html, values)]));
  }, [state.list, application, starter, formatMessage]);

  if (!current) {
    const failed = state.failed || state.list;
    return (
      <div className={style.offerMailState}>
        {formatMessage({ id: failed ? 'offerDefaultFailed' : 'offerTemplateLoading' })}
        {failed ? (
          <Button type="link" onClick={() => onWrite(null)}>
            {formatMessage({ id: 'offerDefaultBlank' })}
          </Button>
        ) : null}
      </div>
    );
  }

  if (viewing) {
    return (
      <div>
        <div className={style.offerDefaultViewHead}>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => setViewing(false)}>
            {formatMessage({ id: 'offerDefaultBack' })}
          </Button>
          <strong>{current.name}</strong>
        </div>
        <div className={style.offerDefaultPaper}>
          <OfferDocument title={current.name} html={pages[current.filename]} />
        </div>
      </div>
    );
  }

  return (
    <div className={style.offerDefaults} role="radiogroup" aria-label={formatMessage({ id: 'offerDefaultPick' })}>
      {list.map(item => (
        <div key={item.filename} className={style.offerDefault}>
          <label>
            <input type="radio" name="offer-default" checked={item === current} onChange={() => setPicked(item.filename)} />
            <span className={style.offerDefaultThumb} aria-hidden="true">
              <iframe title={item.name} tabIndex={-1} sandbox="" scrolling="no" srcDoc={pages[item.filename]} />
            </span>
            <strong>{item.name}</strong>
            <span className={style.offerDefaultDesc}>{item.description}</span>
          </label>
          <div className={style.offerDefaultActions}>
            <Button
              type="link"
              size="small"
              onClick={() => {
                setPicked(item.filename);
                setViewing(true);
              }}
            >
              {formatMessage({ id: 'offerDefaultView' })}
            </Button>
            <Button type="link" size="small" onClick={() => onWrite(item)}>
              {formatMessage({ id: 'offerDefaultWrite' })}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
});

const ALL_FIELDS = OFFER_FIELDS.map(({ name }) => name);

const pickValues = (fields, data) => {
  const values = {};
  OFFER_FIELDS.forEach(({ name, date }) => {
    const value = fields.includes(name) ? data?.[name] : '';
    const text = value ? (date ? dayjs(value).format('YYYY-MM-DD') : String(value).trim()) : '';
    if (text) {
      values[name] = text;
    }
  });
  return values;
};

const missingOf = (fields, values) => OFFER_FIELDS.filter(({ name }) => fields.includes(name) && !values[name]);

/** 左栏补充 Offer 缺失信息，右栏是候选人将收到的邮件，两栏各自滚动；draftRef 保留已填内容，切换模版后不用重填 */
const OfferContent = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Modal@ColumnsLayout', 'components-core:Modal@ScrollRegion']
})(
  withLocale(({ remoteModules, picker, api, id, application, initial, draftRef, selection }) => {
    const [FormInfo, ColumnsLayout, ScrollRegion] = remoteModules;
    const isMobile = useIsMobile();
    const { Input, DatePicker } = FormInfo.fields;
    const { formData, openApi } = FormInfo.useFormContext();
    const { formatMessage } = useIntl();
    const [start] = useState(() => pickValues(ALL_FIELDS, Object.assign({}, initial, draftRef.current)));
    const [values, setValues] = useState(start);
    const { data, error, isLoading, refresh } = useFetch(Object.assign({}, api, { data: { id, applicationId: String(application.id), values } }));
    // 更新预览失败时保留上一次的内容，不影响继续填写
    const mailRef = useRef(null);
    if (!error && data?.fields) {
      mailRef.current = data;
    }
    const mail = mailRef.current;
    const failed = !!error && !isLoading;
    const fieldKey = mail ? mail.fields.join() : '';
    selection.fields = mail?.fields || null;

    // 填写项出现后写入初始内容
    useEffect(() => {
      if (fieldKey) {
        openApi.setFields(
          fieldKey.split(',').map(name => ({ name, value: start[name] })),
          { runValidate: false }
        );
      }
      // 只在填写项变化时写入，避免覆盖正在输入的内容
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fieldKey]);

    const current = fieldKey ? pickValues(fieldKey.split(','), formData) : {};
    selection.values = current;
    const typed = fieldKey ? JSON.stringify(current) : '';
    // 停止输入后再更新预览
    useEffect(() => {
      if (!typed) {
        return undefined;
      }
      const timer = setTimeout(() => {
        const next = JSON.parse(typed);
        fieldKey.split(',').forEach(name => {
          draftRef.current[name] = next[name] || '';
        });
        setValues(next);
      }, 500);
      return () => clearTimeout(timer);
    }, [typed, fieldKey, draftRef]);

    const { name, email } = application.taCandidate;
    const recipient = String(formData?.recipientEmail || '').trim();
    const fields = mail?.fields || [];
    const missing = missingOf(fields, current);
    const groups = OFFER_GROUPS.map(group => Object.assign({}, group, { fields: OFFER_FIELDS.filter(item => item.group === group.key && fields.includes(item.name)) })).filter(group => group.fields.length);
    const form = (
      <>
        {picker}
        <div className={style.offerRecipient}>
          <FormInfo column={1} list={[<Input key="recipientEmail" name="recipientEmail" label={formatMessage({ id: 'offerRecipient' })} rule="REQ EMAIL" />]} />
        </div>
        {groups.length ? (
          <section className={style.offerFill}>
            <div className={style.offerFillHead}>
              <h3 className={style.scheduleTitle}>{formatMessage({ id: 'offerFillTitle' })}</h3>
              <span className={missing.length ? style.offerFillMissing : style.offerFillDone}>{missing.length ? formatMessage({ id: 'offerFillMissing' }, { count: missing.length }) : formatMessage({ id: 'offerFillDone' })}</span>
            </div>
            <p className={style.offerFillHint}>{formatMessage({ id: 'offerFillHint' })}</p>
            {groups.map(group => (
              <FormInfo
                key={group.key}
                title={formatMessage({ id: group.label })}
                column={1}
                list={group.fields.map(({ name, label, placeholder, date }) =>
                  date ? (
                    <DatePicker key={name} name={name} label={formatMessage({ id: label })} rule="REQ" interceptor="date-string" />
                  ) : (
                    <Input key={name} name={name} label={formatMessage({ id: label })} rule="REQ" placeholder={placeholder ? formatMessage({ id: placeholder }) : undefined} />
                  )
                )}
              />
            ))}
          </section>
        ) : null}
      </>
    );
    const preview = mail ? (
      <section className={style.offerMail} aria-label={formatMessage({ id: 'offerPreview' })}>
        <dl className={style.offerMailHead}>
          <div>
            <dt>{formatMessage({ id: 'offerMailTo' })}</dt>
            <dd>
              {recipient === email ? (
                <>
                  {name} <span>{email}</span>
                </>
              ) : (
                recipient
              )}
            </dd>
          </div>
          <div>
            <dt>{formatMessage({ id: 'offerMailSubject' })}</dt>
            <dd>{mail.subject}</dd>
          </div>
          <div>
            <dt>{formatMessage({ id: 'offerMailAttachment' })}</dt>
            <dd>
              <PaperClipOutlined /> {formatMessage({ id: 'offerMailPdf' })}
            </dd>
          </div>
        </dl>
        <OfferDocument title={formatMessage({ id: 'offerPreview' })} html={mail.html} />
      </section>
    ) : (
      <div className={style.offerMailState}>
        {formatMessage({ id: failed ? 'offerPreviewFailed' : 'offerPreviewLoading' })}
        {failed ? (
          <Button type="link" size="small" onClick={() => refresh()}>
            {formatMessage({ id: 'offerRetry' })}
          </Button>
        ) : null}
      </div>
    );

    if (isMobile) {
      return (
        <ScrollRegion inset>
          <div className={style.offerSend}>
            {form}
            {preview}
          </div>
        </ScrollRegion>
      );
    }
    return (
      <ColumnsLayout widths={['360px', '1fr']}>
        <ScrollRegion inset>{form}</ScrollRegion>
        <ScrollRegion inset>{preview}</ScrollRegion>
      </ColumnsLayout>
    );
  })
);

/** selection 记录当前选中的模版 id 和它的填写项，提交时读取；ajax、apis、uploadFile 由页面传入，弹窗内的 preset 可能是嵌入报告的 */
const OfferFields = withLocale(({ application, formModal, selection, ajax, taApis, uploadFile, message }) => {
  const { formatMessage, locale } = useIntl();
  const [uploading, setUploading] = useState(false);
  const [picked, setPicked] = useState('');
  const { data: templates, error, isLoading, reload, refresh } = useFetch(taApis.offerTemplateList);
  // 公司名称和主题色供模版预览；默认模版取不到时，编辑器用它的内容起步
  const { data: starterData, error: starterError } = useFetch(Object.assign({}, taApis.offerTemplateStarter, { params: { language: languageOf(locale) } }));
  const { data: initialData, error: initialError } = useFetch(Object.assign({}, taApis.offerTemplateValues, { params: { applicationId: String(application.id) } }));
  const draftRef = useRef({});
  // 取不到初始内容时从空白开始填；签发日期默认今天
  const initial = initialError || initialData ? Object.assign({}, initialError ? null : initialData, { issueDate: dayjs().format('YYYY-MM-DD') }) : null;
  const starter = (!starterError && starterData) || {};
  const failed = !!error && !isLoading;
  const ready = !error && !isLoading && Array.isArray(templates);
  const list = ready ? templates : [];
  // 默认选最近添加的一份
  const templateId = list.some(item => String(item.id) === picked) ? picked : String(list[0]?.id || '');
  if (selection.id !== templateId) {
    selection.fields = null;
  }
  selection.id = templateId;

  const save = async (api, data) => {
    const { data: resData } = await ajax(Object.assign({}, api, { data }));
    if (resData.code !== 0) {
      // ajax errorHandler 已提示，勿再 toast
      return false;
    }
    setPicked(String(resData.data.id));
    await reload();
    message.success(formatMessage({ id: 'offerTemplateSaved' }));
    return true;
  };

  const saveLive = async file => {
    try {
      const { data } = await uploadFile({ file });
      const fileId = data.code === 0 ? fileIdOf(data.data) : '';
      if (!fileId) {
        throw new Error(data.msg);
      }
      return await save(taApis.offerTemplateUpload, { fileId, filename: file.name });
    } catch (e) {
      message.error(e.message || formatMessage({ id: 'offerTemplateUploadFailed' }));
      return false;
    }
  };

  const uploadLive = async files => {
    const file = [].concat(files)[0];
    if (!file) {
      return;
    }
    if (!/\.live$/i.test(file.name)) {
      message.error(formatMessage({ id: 'offerTemplateLiveOnly' }));
      return;
    }
    if (file.size > MAX_LIVE_MB * 1024 * 1024) {
      message.error(formatMessage({ id: 'offerTemplateTooLarge' }, { size: MAX_LIVE_MB }));
      return;
    }
    setUploading(true);
    await saveLive(file);
    setUploading(false);
  };

  const writeTemplate = base => {
    const api = formModal({
      title: formatMessage({ id: 'offerTemplateAdd' }),
      size: 'default',
      saveText: formatMessage({ id: 'offerTemplateSave' }),
      formProps: {
        data: { subject: base?.subject || starter.subject || '', html: base?.html || starter.html || '' },
        onSubmit: async values => {
          if (!(await save(taApis.offerTemplateCreate, { name: values.name, subject: values.subject, html: values.html }))) return false;
          api.close();
        }
      },
      children: <OfferTemplateFields starter={starter} application={application} />
    });
  };

  const addTemplate = () => {
    const defaults = { current: null };
    const api = formModal({
      title: formatMessage({ id: 'offerTemplateAdd' }),
      size: 'default',
      saveText: formatMessage({ id: 'offerDefaultUse' }),
      formProps: {
        data: {},
        onSubmit: async () => {
          const chosen = defaults.current;
          if (!chosen) {
            message.warning(formatMessage({ id: 'offerDefaultRequired' }));
            return false;
          }
          // 已经加过的直接选中，不重复添加
          const added = list.find(item => item.name === chosen.name);
          if (added) {
            setPicked(String(added.id));
          } else if (!(await saveLive(new File([chosen.blob], chosen.filename, { type: 'application/zip' })))) {
            return false;
          }
          api.close();
        }
      },
      children: (
        <OfferDefaultPicker
          starter={starter}
          application={application}
          selection={defaults}
          onWrite={base => {
            api.close();
            writeTemplate(base);
          }}
        />
      )
    });
  };

  if (!ready) {
    return (
      <div className={style.offerMailState}>
        {formatMessage({ id: failed ? 'offerTemplateLoadFailed' : 'offerTemplateLoading' })}
        {failed ? (
          <Button type="link" size="small" onClick={() => refresh()}>
            {formatMessage({ id: 'offerRetry' })}
          </Button>
        ) : null}
      </div>
    );
  }

  const uploadProps = { accept: ['.live'], loading: uploading, disabled: uploading, buttonText: formatMessage({ id: 'offerTemplateUpload' }), onChange: uploadLive };

  if (!list.length) {
    return (
      <div className={style.offerEmpty}>
        <FileTextOutlined className={style.offerEmptyIcon} />
        <h3>{formatMessage({ id: 'offerTemplateEmpty' })}</h3>
        <p>{formatMessage({ id: 'offerTemplateEmptyHint' })}</p>
        <div className={style.offerEmptyActions}>
          <Button type="primary" icon={<PlusOutlined />} onClick={addTemplate}>
            {formatMessage({ id: 'offerTemplateAdd' })}
          </Button>
          <FileInput {...uploadProps} />
        </div>
      </div>
    );
  }

  if (!initial) {
    return <div className={style.offerMailState}>{formatMessage({ id: 'offerPreviewLoading' })}</div>;
  }

  const picker = (
    <div className={style.offerPicker}>
      <label htmlFor="offer-template">{formatMessage({ id: 'offerTemplate' })}</label>
      <Select id="offer-template" value={templateId} onChange={setPicked} options={list.map(item => ({ value: String(item.id), label: item.name }))} />
      <div className={style.offerPickerActions}>
        <Button type="link" icon={<PlusOutlined />} onClick={addTemplate}>
          {formatMessage({ id: 'offerTemplateAdd' })}
        </Button>
        <FileInput type="link" {...uploadProps} />
      </div>
    </div>
  );

  return <OfferContent key={templateId} picker={picker} api={taApis.offerTemplatePreview} id={templateId} application={application} initial={initial} draftRef={draftRef} selection={selection} />;
});

export const openOfferModal = ({ formModal, formatMessage, message, ajax, taApis, uploadFile, application, title, onSubmit }) => {
  const selection = { id: '', fields: null, values: {} };
  const warnMissing = values => {
    const missing = missingOf(selection.fields || [], pickValues(selection.fields || [], values));
    if (missing.length) {
      message.warning(formatMessage({ id: 'offerFillRequired' }, { fields: missing.map(({ label }) => formatMessage({ id: label })).join('、') }));
    }
    return missing.length > 0;
  };
  const api = formModal({
    title,
    size: 'large',
    bodyScroll: false,
    saveText: formatMessage({ id: 'offerSendConfirm' }),
    formProps: {
      data: { recipientEmail: application.taCandidate?.email || '' },
      onError: () => warnMissing(selection.values),
      onSubmit: async values => {
        if (!selection.id) {
          message.warning(formatMessage({ id: 'offerTemplateRequired' }));
          return false;
        }
        if (!selection.fields) {
          message.warning(formatMessage({ id: 'offerPreviewLoading' }));
          return false;
        }
        if (warnMissing(values)) {
          return false;
        }
        if (!(await onSubmit({ templateId: selection.id, email: String(values.recipientEmail || '').trim(), values: pickValues(selection.fields, values) }))) return false;
        message.success(formatMessage({ id: 'offerSending' }));
        api.close();
      }
    },
    children: <OfferFields application={application} formModal={formModal} selection={selection} ajax={ajax} taApis={taApis} uploadFile={uploadFile} message={message} />
  });
};
