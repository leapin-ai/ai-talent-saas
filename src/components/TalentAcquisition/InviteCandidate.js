import { useRef, useState } from 'react';
import { Button, Checkbox } from 'antd';
import { CloseOutlined, FileTextOutlined, LoadingOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { FileInput, useFileUpload } from '@kne/react-file';
import '@kne/react-file/dist/index.css';
import { fileIdOf } from './constants';
import { activeJobField, jobIdOf } from './activeJobField';
import StandardResume, { basicFields, basicFormOf, basicSaveOf, selectText } from './StandardResume';
import style from './style.module.scss';

const ACCEPT = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png'];
const FILE_SIZE_MB = 30;
const BASIC_KEYS = ['name', 'gender', 'phone', 'email', 'city', 'degree'];

const textOf = value => String((value && typeof value === 'object' ? value.phone || value.number || value.value : value) || '').trim();
const digitsOf = value => textOf(value).replace(/\D/g, '');

// 手机号控件会补国家码，比较时只看尾号是否一致
const sameValue = (key, current, filled) => {
  if (key === 'phone') {
    return digitsOf(current).endsWith(digitsOf(filled)) && !!digitsOf(filled);
  }
  return key === 'city' ? selectText(current) === selectText(filled) : textOf(current) === textOf(filled);
};

const filledEntries = source => Object.entries(source || {}).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value != null && value !== ''));

const hasValue = (key, value) => !!(key === 'city' ? selectText(value) : textOf(value));

const isBasicReady = values => !!textOf(values.name) && !!(textOf(values.phone) || textOf(values.email)) && (!textOf(values.email) || /^\S+@\S+\.\S+$/.test(textOf(values.email)));

const STATUS_TEXT = { idle: 'inviteResumeHint', uploading: 'inviteUploading', parsing: 'inviteParsing', ready: 'inviteReview', failed: 'inviteParseFailed' };

const InviteCandidateFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Enum', 'components-core:InfoPage']
})(({ remoteModules, formatMessage, formModal, confirmModal, message, uploadFile, parseResume, jobListApi, draftRef }) => {
  const [FormInfo, Enum, InfoPage] = remoteModules;
  const { openApi } = FormInfo.useFormContext();
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState('idle');
  const [resume, setResume] = useState(null);
  // 收起编辑时的基本信息快照；为 null 表示正在编辑
  const [basic, setBasic] = useState(null);
  const basicRef = useRef(null);
  const fileIdRef = useRef('');
  const autoFilledRef = useRef({});

  const updateResume = next => {
    draftRef.current.resume = next;
    setResume(next);
  };

  const updateStatus = next => {
    draftRef.current.status = next;
    setStatus(next);
  };

  const editBasic = () => setBasic(null);
  draftRef.current.editBasic = editBasic;

  const showBasic = values => {
    const saved = basicSaveOf(values);
    setBasic(saved);
    if (draftRef.current.resume) {
      updateResume(Object.assign({}, draftRef.current.resume, saved));
    }
  };

  const finishBasic = () => {
    const values = openApi.getFormData() || {};
    if (isBasicReady(values)) {
      showBasic(values);
      return;
    }
    openApi.validateAll();
    if (textOf(values.name) && !textOf(values.phone) && !textOf(values.email)) {
      message.error(formatMessage({ id: 'inviteNeedContact' }));
    }
  };

  // 只写入空着的、或仍是上次自动填入的字段，不覆盖手工输入；返回写入后的完整基本信息
  const fillBasic = parsed => {
    const current = openApi.getFormData() || {};
    const next = basicFormOf(parsed);
    const fields = BASIC_KEYS.filter(key => !hasValue(key, current[key]) || sameValue(key, current[key], autoFilledRef.current[key])).map(name => ({ name, value: next[name] }));
    autoFilledRef.current = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
    if (fields.length) {
      openApi.setFields(fields, { runValidate: false });
    }
    return Object.assign({}, current, autoFilledRef.current);
  };

  const setFileId = fileId => {
    fileIdRef.current = fileId;
    draftRef.current.resumeFileId = fileId;
  };

  const onUploaded = async ([uploaded]) => {
    const fileId = fileIdOf(uploaded);
    // 首次上传时保留已手填的经历；更换简历则以新简历为准
    const replacing = !!fileIdRef.current;
    setFileId(fileId);
    setFile(uploaded);
    updateStatus('parsing');
    const parsed = await parseResume(fileId).catch(() => null);
    // 解析期间换了或移除了文件，丢弃旧结果
    if (fileIdRef.current !== fileId) {
      return;
    }
    const recognized = filledEntries(parsed).length > 0;
    const kept = replacing ? null : draftRef.current.resume;
    updateResume(recognized ? Object.assign({}, kept, Object.fromEntries(filledEntries(parsed))) : kept);
    const values = fillBasic(recognized ? parsed : {});
    // 正在输入时不收起，避免打断
    if (recognized && isBasicReady(values) && !basicRef.current?.contains(document.activeElement)) {
      showBasic(values);
    } else {
      editBasic();
    }
    updateStatus(recognized ? 'ready' : 'failed');
  };

  const removeFile = () => {
    setFileId('');
    setFile(null);
    updateResume(null);
    fillBasic({});
    editBasic();
    updateStatus('idle');
  };

  const { fileList: uploadingList, onFileSelected } = useFileUpload({
    maxLength: 1,
    multiple: false,
    value: [],
    accept: ACCEPT,
    fileSize: FILE_SIZE_MB,
    onUpload: uploadFile,
    onAdd: () => {
      draftRef.current.uploading = true;
    },
    onError: () => {
      draftRef.current.uploading = false;
    },
    onChange: list => {
      draftRef.current.uploading = false;
      return onUploaded(list);
    }
  });

  const uploading = uploadingList[0];
  const shownStatus = uploading ? 'uploading' : status;
  const busy = shownStatus === 'uploading' || shownStatus === 'parsing';
  const shownFile = uploading || file;
  // 没有可核对的解析结果时按手填处理：表单常驻，经历按需添加
  const manual = shownStatus !== 'ready';
  const fields = basicFields({ FormInfo, Enum, formatMessage });

  return (
    <div className={`${style.inviteCandidate} system-no-max-width`}>
      {jobListApi ? <FormInfo column={1} list={[activeJobField({ FormInfo, formatMessage, api: jobListApi })]} /> : null}

      <div
        className={`${style.inviteResume} ${shownStatus === 'failed' ? style.inviteResumeFailed : ''}`}
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          event.preventDefault();
          const files = Array.from(event.dataTransfer?.files || []).slice(0, 1);
          if (files.length && !busy) {
            onFileSelected(files);
          }
        }}
      >
        <span className={style.inviteResumeIcon} aria-hidden>
          {busy ? <LoadingOutlined /> : <FileTextOutlined />}
        </span>
        <div className={style.inviteResumeMain}>
          <div className={style.inviteResumeTitle}>{shownFile ? shownFile.filename : formatMessage({ id: 'inviteResumeTitle' })}</div>
          <div className={style.inviteResumeText} role="status">
            {formatMessage({ id: STATUS_TEXT[shownStatus] })}
          </div>
        </div>
        <div className={style.inviteResumeActions}>
          <FileInput accept={ACCEPT} multiple={false} disabled={busy} buttonText={formatMessage({ id: file ? 'inviteReplaceResume' : 'inviteUploadResume' })} onChange={onFileSelected} />
          {file && !uploading ? <Button type="text" icon={<CloseOutlined />} aria-label={formatMessage({ id: 'inviteRemoveResume' })} title={formatMessage({ id: 'inviteRemoveResume' })} onClick={removeFile} /> : null}
        </div>
      </div>

      {basic ? (
        <InfoPage.Part
          title={formatMessage({ id: 'inviteContact' })}
          extra={
            <Button type="link" onClick={editBasic}>
              {formatMessage({ id: 'resumeEdit' })}
            </Button>
          }
        >
          <div className={style.invitePart}>
            <StandardResume part="basic" data={Object.assign({}, resume, basic)} formatMessage={formatMessage} />
          </div>
        </InfoPage.Part>
      ) : null}
      {/* 展示时只隐藏表单，卸载会丢掉字段值和校验 */}
      <div ref={basicRef} className={style.inviteFields} hidden={!!basic}>
        <FormInfo
          title={formatMessage({ id: 'inviteContact' })}
          subtitle={formatMessage({ id: 'inviteContactHint' })}
          extra={
            manual ? null : (
              <Button type="link" onClick={finishBasic}>
                {formatMessage({ id: 'inviteBasicDone' })}
              </Button>
            )
          }
          column={2}
          list={fields.slice(0, 4)}
        />
        <FormInfo title={formatMessage({ id: 'inviteMore' })} subtitle={formatMessage({ id: 'inviteMoreHint' })} column={2} list={fields.slice(4)} />
      </div>

      <InfoPage.Part title={formatMessage({ id: manual ? 'inviteExperience' : 'inviteDetail' })} subtitle={manual ? formatMessage({ id: 'inviteExperienceHint' }) : null}>
        <div className={style.invitePart}>
          <StandardResume part="detail" data={resume || {}} formatMessage={formatMessage} editable collapseEmpty={manual} formModal={formModal} confirmModal={confirmModal} onSave={updateResume} />
        </div>
      </InfoPage.Part>
    </div>
  );
});

const InviteModalBody = ({ canInvite, formatMessage, draftRef, ...fieldsProps }) => {
  const [sendInvite, setSendInvite] = useState(false);
  draftRef.current.sendInvite = canInvite && sendInvite;
  return (
    <div className={style.inviteCandidate}>
      <InviteCandidateFields formatMessage={formatMessage} draftRef={draftRef} {...fieldsProps} />
      <Checkbox checked={canInvite && sendInvite} disabled={!canInvite} onChange={event => setSendInvite(event.target.checked)}>
        {formatMessage({ id: canInvite ? 'inviteDirectAi' : 'inviteCannotAi' })}
      </Checkbox>
    </div>
  );
};

export const openInviteModal = ({ formModal, confirmModal, formatMessage, message, uploadFile, parseResume, jobId, jobListApi, canInvite = true, onInvite }) => {
  const draftRef = { current: { status: 'idle', uploading: false, resume: null, resumeFileId: '', sendInvite: false } };
  const api = formModal({
    title: formatMessage({ id: 'invite' }),
    size: 'default',
    saveText: formatMessage({ id: 'inviteSend' }),
    formProps: {
      onError: () => draftRef.current.editBasic?.(),
      onSubmit: async values => {
        const { status, uploading, resume, resumeFileId } = draftRef.current;
        const basic = basicSaveOf(values);
        const { name, phone, email } = basic;
        const error = uploading || status === 'parsing' ? 'inviteParsing' : !phone && !email ? 'inviteNeedContact' : '';
        if (error) {
          message.error(formatMessage({ id: error }));
          if (error === 'inviteNeedContact') {
            draftRef.current.editBasic?.();
          }
          return false;
        }
        // 只填了联系方式时不提交简历内容，避免清掉候选人已有的简历
        const hasDetail = resumeFileId || filledEntries(Object.assign({}, resume, basic, { name: '', phone: '', email: '' })).length > 0;
        const invited = await onInvite(
          Object.assign({ jobId: jobId || jobIdOf(values.jobId), sendInvite: !!draftRef.current.sendInvite }, { name, phone, email }, hasDetail ? { resumeFileId, resume: Object.assign({}, resume, basic) } : {})
        );
        if (!invited) {
          return false;
        }
        api.close();
      }
    },
    children: (
      <InviteModalBody canInvite={canInvite} message={message} formatMessage={formatMessage} formModal={formModal} confirmModal={confirmModal} uploadFile={uploadFile} parseResume={parseResume} jobListApi={jobListApi} draftRef={draftRef} />
    )
  });
};
