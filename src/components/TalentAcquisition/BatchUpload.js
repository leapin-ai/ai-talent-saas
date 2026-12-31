import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Checkbox, Input } from 'antd';
import { DeleteOutlined, FileTextOutlined, LoadingOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import createDeferred from '@kne/create-deferred';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { FileInput } from '@kne/react-file';
import '@kne/react-file/dist/index.css';
import { useIntl } from '@kne/react-intl';
import uniqueId from 'lodash/uniqueId';
import { activeJobField, jobIdOf } from './activeJobField';
import { contactKey, isDone, missingOf, phoneText, textOf, viewRows } from './batchRows';
import { SHEET_ACCEPT, downloadTemplate, readSheet } from './batchSheet';
import { fileIdOf, stageText } from './constants';
import StandardResume from './StandardResume';
import style from './style.module.scss';

const ACCEPT = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png'];
const FILE_SIZE_MB = 30;
const MAX_RESUMES = 50;
const MAX_ROWS = 200;
const CONCURRENT = 3;

const STATUS = {
  uploading: ['blue', 'batchUploading'],
  parsing: ['blue', 'batchParsing'],
  uploadFailed: ['red', 'batchUploadFailed'],
  parseFailed: ['orange', 'batchParseFailed'],
  needInfo: ['orange', 'batchNeedInfo'],
  duplicate: ['orange', 'batchDuplicate'],
  inJob: ['gray', 'batchInJob'],
  archived: ['gray', 'batchArchived'],
  ready: ['green', 'batchReady'],
  submitting: ['blue', 'batchSubmitting'],
  invited: ['green', 'batchInvited'],
  joined: ['green', 'batchJoined'],
  alreadyInvited: ['green', 'batchAlreadyInvited'],
  laterStage: ['green', 'batchLaterStage'],
  screeningFailed: ['gray', 'batchScreeningFailed'],
  failed: ['red', 'batchFailed']
};

const TONE_CLASS = { blue: style.badgeBlue, green: style.badgeGreen, orange: style.badgeOrange, red: style.badgeRed, gray: style.badgeGray };

const hasContent = resume => Object.values(resume || {}).some(value => (Array.isArray(value) ? value.length > 0 : value != null && value !== ''));

const resumeOf = row => Object.assign({}, row.resume, { name: textOf(row.name), phone: textOf(row.phone), email: textOf(row.email) });

// 只有联系方式时不提交简历内容，避免冲掉候选人已有的简历
const hasResume = row => !!row.fileId || hasContent(Object.assign({}, row.resume, { name: '', phone: '', email: '' }));

const isBlank = row => !row.file && !hasResume(row) && !textOf(row.name) && !textOf(row.phone) && !textOf(row.email);

const matchExt = (file, list) => list.some(ext => file.name.toLowerCase().endsWith(ext));

const reasonOf = (row, formatMessage) => {
  switch (row.status) {
    case 'needInfo':
      return formatMessage({ id: missingOf(row) });
    case 'parseFailed': {
      const parseMessage = row.parseError === 'resumeTooLarge' ? 'batchParseTooLarge' : row.parseError === 'parseEmpty' ? 'batchParseEmpty' : 'batchParseFailed';
      return `${formatMessage({ id: parseMessage })}${formatMessage({ id: 'batchParseFailedHint' })}`;
    }
    case 'uploadFailed':
      return row.uploadError;
    case 'duplicate':
      return formatMessage({ id: 'batchDuplicateHint' });
    case 'inJob':
      return formatMessage({ id: 'batchInJobHint' }, { stage: stageText(formatMessage, row.stage) });
    case 'archived':
      return formatMessage({ id: 'batchArchivedHint' });
    case 'failed':
      return row.joined ? formatMessage({ id: 'batchJoinedNotInvited' }, { reason: row.error }) : row.error;
    default:
      return '';
  }
};

const ResumeDetail = createWithRemoteLoader({
  modules: ['components-core:FormInfo@useFormModal', 'components-core:Modal@useConfirmModal']
})(({ remoteModules, defaultResume, editable, formatMessage, onChange }) => {
  const [useFormModal, useConfirmModal] = remoteModules;
  const formModal = useFormModal();
  const confirmModal = useConfirmModal();
  const [resume, setResume] = useState(defaultResume);
  return (
    <StandardResume
      data={resume}
      formatMessage={formatMessage}
      editable={editable}
      formModal={formModal}
      confirmModal={confirmModal}
      onSave={next => {
        setResume(next);
        onChange(next);
      }}
    />
  );
});

// 放在弹窗内容里，详情弹窗才会叠在上层
const BatchRows = createWithRemoteLoader({
  modules: ['components-core:Modal@useModal', 'components-core:FormInfo@PhoneNumber']
})(({ remoteModules, rows, disabled, formatMessage, onPatch, onRemove, onRetry }) => {
  const [useModal, PhoneNumber] = remoteModules;
  const modal = useModal();
  const selectable = rows.filter(row => row.selectable);
  const selectedCount = selectable.filter(row => row.selected).length;

  const openResume = row =>
    modal({
      title: textOf(row.name) || row.filename,
      footerButtons: [{ type: 'primary', children: formatMessage({ id: 'inviteBasicDone' }) }],
      children: (
        <ResumeDetail
          defaultResume={resumeOf(row)}
          editable={!isDone(row)}
          formatMessage={formatMessage}
          onChange={next => onPatch(row.key, { resume: next, name: textOf(next.name), phone: phoneText(next.phone), email: textOf(next.email) })}
        />
      )
    });

  const field = (row, name, label) => (
    <Input
      className={style.batchField}
      value={row[name]}
      placeholder={formatMessage({ id: label })}
      aria-label={`${row.filename} ${formatMessage({ id: label })}`}
      maxLength={100}
      autoFocus={name === 'name' && row.source === 'manual'}
      disabled={disabled || row.phase !== 'ready' || isDone(row)}
      onChange={event => onPatch(row.key, { [name]: event.target.value })}
    />
  );

  return (
    <div className={style.batchTable}>
      <div className={`${style.batchRow} ${style.batchHead}`}>
        <Checkbox
          aria-label={formatMessage({ id: 'batchSelectAll' })}
          disabled={disabled || !selectable.length}
          checked={selectedCount > 0 && selectedCount === selectable.length}
          indeterminate={selectedCount > 0 && selectedCount < selectable.length}
          onChange={event => selectable.forEach(row => onPatch(row.key, { checked: event.target.checked }))}
        />
        {['batchSource', 'resumeName', 'resumePhone', 'resumeEmail', 'status'].map(id => (
          <span key={id}>{formatMessage({ id })}</span>
        ))}
        <span />
      </div>
      {rows.map(row => {
        const [tone, label] = STATUS[row.status];
        const reason = reasonOf(row, formatMessage);
        const busy = ['uploading', 'parsing', 'submitting'].includes(row.status);
        return (
          <div key={row.key} className={style.batchRow}>
            <Checkbox aria-label={row.filename} disabled={disabled || !row.selectable} checked={row.selected} onChange={event => onPatch(row.key, { checked: event.target.checked })} />
            <Button type="link" className={style.batchFile} title={row.filename} disabled={row.phase !== 'ready' || row.status === 'submitting' || (disabled && !isDone(row))} onClick={() => openResume(row)}>
              {row.filename}
            </Button>
            {field(row, 'name', 'resumeName')}
            <div className={style.batchField}>
              <PhoneNumber.Field
                format="string"
                value={row.phone}
                placeholder={formatMessage({ id: 'resumePhone' })}
                aria-label={`${row.filename} ${formatMessage({ id: 'resumePhone' })}`}
                disabled={disabled || row.phase !== 'ready' || isDone(row)}
                onChange={phone => onPatch(row.key, { phone })}
              />
            </div>
            {field(row, 'email', 'resumeEmail')}
            <div className={style.batchStatus} role="status">
              <span className={`${style.badge} ${TONE_CLASS[tone]}`}>
                {busy ? <LoadingOutlined className={style.batchSpin} /> : null}
                {formatMessage({ id: label })}
              </span>
              {reason ? <div className={style.batchReason}>{reason}</div> : null}
            </div>
            <div className={style.batchActions}>
              {row.status === 'uploadFailed' || row.status === 'parseFailed' ? (
                <Button type="text" icon={<ReloadOutlined />} title={formatMessage({ id: 'batchRetry' })} aria-label={formatMessage({ id: 'batchRetry' })} disabled={disabled} onClick={() => onRetry(row)} />
              ) : null}
              {isDone(row) ? null : <Button type="text" icon={<DeleteOutlined />} title={formatMessage({ id: 'batchRemove' })} aria-label={formatMessage({ id: 'batchRemove' })} disabled={disabled} onClick={() => onRemove(row.key)} />}
            </div>
          </div>
        );
      })}
    </div>
  );
});

const BatchUpload = createWithRemoteLoader({
  modules: ['components-core:Modal', 'components-core:Modal@useConfirmModal', 'components-core:FormInfo']
})(({ remoteModules, jobId: fixedJobId, jobListApi, uploadFile, parseResume, checkItems, submitItems, onChanged, onClose }) => {
  const [Modal, useConfirmModal, FormInfo] = remoteModules;
  const { Form } = FormInfo;
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const confirmModal = useConfirmModal();
  const deferred = useMemo(() => createDeferred(CONCURRENT), []);
  const [rows, setRows] = useState([]);
  const [pickedJobId, setPickedJobId] = useState('');
  const [sendInvite, setSendInvite] = useState(true);
  const [canInvite, setCanInvite] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const rowsRef = useRef([]);
  const closedRef = useRef(false);
  const changedRef = useRef(false);
  const jobId = fixedJobId || pickedJobId;
  const jobIdRef = useRef(jobId);
  jobIdRef.current = jobId;

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
    };
  }, []);

  const updateRows = updater => {
    rowsRef.current = updater(rowsRef.current);
    setRows(rowsRef.current);
  };

  const patchRow = (key, patch) =>
    updateRows(list =>
      list.map(row => {
        if (row.key !== key) {
          return row;
        }
        const next = Object.assign({}, row, patch);
        // 联系方式变了，之前的查重结果作废
        return contactKey(next) === contactKey(row) ? next : Object.assign(next, { stage: '' });
      })
    );

  const hasRow = key => !closedRef.current && rowsRef.current.some(row => row.key === key);

  const parseRow = async (key, fileId, force) => {
    patchRow(key, { phase: 'parsing', parseError: '' });
    const result = await parseResume({ id: fileId, force }).catch(() => null);
    const resume = result?.resume;
    if (!hasContent(resume)) {
      patchRow(key, { phase: 'ready', parseError: result?.error === 'resumeTooLarge' ? 'resumeTooLarge' : result?.error ? 'parseFailed' : 'parseEmpty', parseEmpty: !!resume });
      return;
    }
    const current = rowsRef.current.find(row => row.key === key) || {};
    patchRow(key, {
      phase: 'ready',
      resume,
      name: textOf(current.name) || textOf(resume.name),
      phone: textOf(current.phone) || phoneText(resume.phone),
      email: textOf(current.email) || textOf(resume.email)
    });
  };

  const uploadRow = async ({ key, file }) => {
    patchRow(key, { phase: 'uploading', uploadError: '' });
    try {
      const { data } = await uploadFile({ file });
      const fileId = data.code === 0 ? fileIdOf(data.data) : '';
      if (!fileId) {
        throw new Error(data.msg);
      }
      patchRow(key, { fileId });
      return fileId;
    } catch (e) {
      patchRow(key, { phase: 'uploadFailed', uploadError: e.message || formatMessage({ id: 'batchUploadFailedHint' }) });
      return '';
    }
  };

  const processRow = row =>
    deferred(async () => {
      if (!hasRow(row.key)) {
        return;
      }
      const fileId = row.fileId || (await uploadRow(row));
      if (fileId && hasRow(row.key)) {
        await parseRow(row.key, fileId, !!row.parseEmpty);
      }
    });

  const appendRows = added => {
    if (rowsRef.current.length + added.length > MAX_ROWS) {
      message.error(formatMessage({ id: 'batchTooMany' }, { count: MAX_ROWS }));
      return false;
    }
    updateRows(list => [...list, ...added.map(row => Object.assign({ key: uniqueId('batch-'), phase: 'ready', name: '', phone: '', email: '', stage: '' }, row))]);
    return true;
  };

  const addManual = () => appendRows([{ source: 'manual', filename: formatMessage({ id: 'batchManual' }) }]);

  const importSheet = async file => {
    const list = await readSheet(file).catch(() => null);
    if (closedRef.current) {
      return;
    }
    if (!list?.length) {
      message.error(formatMessage({ id: list ? 'batchSheetEmpty' : 'batchSheetInvalid' }, { filename: file.name }));
      return;
    }
    appendRows(list.map(({ line, ...row }) => Object.assign(row, { phone: phoneText(row.phone), filename: formatMessage({ id: 'batchSheetLine' }, { filename: file.name, line }) })));
  };

  const addFiles = files => {
    files.filter(file => matchExt(file, SHEET_ACCEPT)).forEach(importSheet);
    addResumes(files.filter(file => !matchExt(file, SHEET_ACCEPT)));
  };

  const addResumes = files => {
    const accepted = files.filter(file => {
      const valid = matchExt(file, ACCEPT) && file.size <= FILE_SIZE_MB * 1024 * 1024;
      if (!valid) {
        message.error(formatMessage({ id: 'batchFileInvalid' }, { filename: file.name }));
      }
      return valid;
    });
    if (rowsRef.current.filter(row => row.file).length + accepted.length > MAX_RESUMES) {
      message.error(formatMessage({ id: 'batchTooManyResumes' }, { count: MAX_RESUMES }));
      return;
    }
    const added = accepted.map(file => ({ key: uniqueId('batch-'), file, filename: file.name, phase: 'uploading' }));
    if (appendRows(added)) {
      added.forEach(processRow);
    }
  };

  /** 返回 false 表示没查成 */
  const runCheck = async () => {
    const targetJobId = jobIdRef.current;
    const targets = rowsRef.current.filter(row => row.phase === 'ready' && !isDone(row) && !missingOf(row));
    const result = await checkItems({ jobId: targetJobId, items: targets.map(row => ({ key: row.key, email: textOf(row.email), phone: textOf(row.phone) })) }).catch(() => null);
    if (!result) {
      return false;
    }
    if (targetJobId !== jobIdRef.current) {
      return false;
    }
    setCanInvite(result.canInvite);
    const checked = new Map(targets.map(row => [row.key, contactKey(row)]));
    const stages = new Map(result.results.map(item => [item.key, item.stage]));
    updateRows(list =>
      list.map(row => {
        // 已加入但邀请没发出去的，本来就在职位里，不算重复
        if (row.joined || checked.get(row.key) !== contactKey(row) || stages.get(row.key) === row.stage) {
          return row;
        }
        return Object.assign({}, row, { stage: stages.get(row.key), checked: undefined });
      })
    );
    return true;
  };

  const checkKey = JSON.stringify([jobId, rows.filter(row => row.phase === 'ready' && !isDone(row) && !missingOf(row)).map(row => [row.key, contactKey(row)])]);
  const runCheckRef = useRef(runCheck);
  runCheckRef.current = runCheck;
  useEffect(() => {
    if (!jobId || submitting) {
      return undefined;
    }
    const timer = setTimeout(() => runCheckRef.current(), 500);
    return () => clearTimeout(timer);
  }, [checkKey, jobId, submitting]);

  const changeJob = values => {
    const next = String(jobIdOf(values?.jobId) || '');
    if (next === jobIdRef.current) {
      return;
    }
    jobIdRef.current = next;
    setPickedJobId(next);
    setCanInvite(true);
    updateRows(list => list.map(row => (isDone(row) ? row : Object.assign({}, row, { stage: '', checked: undefined }))));
  };

  const view = viewRows(rows);
  const countOf = (...statuses) => view.filter(row => statuses.includes(row.status)).length;
  const selectedCount = view.filter(row => row.selected).length;
  const started = rows.some(row => isDone(row) || row.result);
  const invite = canInvite && sendInvite;

  const submitRow = async row => {
    patchRow(row.key, { result: 'submitting' });
    const data = {
      jobId,
      sendInvite: invite,
      items: [{ key: row.key, name: textOf(row.name), email: textOf(row.email), phone: textOf(row.phone), resumeFileId: row.fileId, resume: hasResume(row) ? resumeOf(row) : undefined, applicationId: row.applicationId }]
    };
    const response = await submitItems(data).catch(() => null);
    const result = response?.results?.[0];
    if (result?.ok || result?.joined) {
      changedRef.current = true;
    }
    patchRow(row.key, {
      result: result?.ok ? result.status : 'failed',
      joined: !!result?.joined,
      applicationId: result?.applicationId || row.applicationId,
      error: result?.error || formatMessage({ id: 'batchSubmitError' }),
      checked: undefined
    });
    return !!result;
  };

  const submit = async () => {
    if (!jobId) {
      message.error(formatMessage({ id: 'inviteJobPlaceholder' }));
      return;
    }
    setSubmitting(true);
    if (await runCheck()) {
      const targets = viewRows(rowsRef.current).filter(row => row.selected);
      for (const row of targets) {
        // 请求本身没成功时停下，避免整批逐个报错
        if (closedRef.current || !(await submitRow(row))) {
          break;
        }
      }
    }
    setSubmitting(false);
    if (closedRef.current && changedRef.current) {
      onChanged();
    }
  };

  const close = () => {
    if (changedRef.current) {
      onChanged();
    }
    onClose();
  };

  const requestClose = () => {
    if (rowsRef.current.every(row => isDone(row) || isBlank(row))) {
      close();
      return;
    }
    confirmModal({ title: formatMessage({ id: submitting ? 'batchCloseSubmitting' : 'batchCloseConfirm' }), danger: true, onConfirm: close });
  };

  const summary = [
    ['batchCountReady', countOf('ready')],
    ['batchCountBusy', countOf('uploading', 'parsing')],
    ['batchCountTodo', countOf('needInfo', 'parseFailed', 'uploadFailed', 'duplicate', 'inJob', 'archived')],
    ['batchCountDone', countOf('invited', 'joined', 'alreadyInvited', 'laterStage')],
    ['batchCountScreening', countOf('screeningFailed')],
    ['batchCountFailed', countOf('failed')]
  ].filter(([, count]) => count > 0);

  return (
    <Modal
      open
      size="large"
      title={formatMessage({ id: 'batchInvite' })}
      onClose={requestClose}
      footer={
        <Checkbox checked={invite} disabled={!canInvite || submitting} onChange={event => setSendInvite(event.target.checked)}>
          {formatMessage({ id: canInvite ? 'batchSendInvite' : 'batchCannotInvite' })}
        </Checkbox>
      }
      footerButtons={[
        { children: formatMessage({ id: 'batchClose' }), autoClose: false, onClick: requestClose },
        { type: 'primary', children: formatMessage({ id: 'batchSubmit' }, { count: selectedCount }), autoClose: false, disabled: !selectedCount || submitting, onClick: submit }
      ]}
    >
      <div className={`${style.inviteCandidate} system-no-max-width`}>
        {fixedJobId ? null : (
          <Form onFormDataChange={changeJob}>
            <FormInfo column={1} list={[activeJobField({ FormInfo, formatMessage, api: jobListApi, disabled: started || submitting })]} />
          </Form>
        )}
        <div
          className={style.inviteResume}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            const files = Array.from(event.dataTransfer?.files || []);
            if (files.length && !submitting) {
              addFiles(files);
            }
          }}
        >
          <span className={style.inviteResumeIcon} aria-hidden>
            <FileTextOutlined />
          </span>
          <div className={style.inviteResumeMain}>
            <div className={style.inviteResumeTitle}>{formatMessage({ id: 'batchDropTitle' })}</div>
            <div className={style.inviteResumeText}>{formatMessage({ id: 'batchDropHint' }, { count: MAX_RESUMES })}</div>
            <div className={style.inviteResumeText}>
              {formatMessage({ id: 'batchSheetHint' })}
              <Button type="link" size="small" onClick={() => downloadTemplate({ headers: ['resumeName', 'resumePhone', 'resumeEmail'].map(id => formatMessage({ id })), filename: formatMessage({ id: 'batchTemplateFile' }) })}>
                {formatMessage({ id: 'batchTemplate' })}
              </Button>
            </div>
          </div>
          <div className={style.inviteResumeActions}>
            <Button icon={<PlusOutlined />} disabled={submitting} onClick={addManual}>
              {formatMessage({ id: 'batchAddManual' })}
            </Button>
            <FileInput accept={[...ACCEPT, ...SHEET_ACCEPT]} multiple disabled={submitting} buttonText={formatMessage({ id: 'batchPick' })} onChange={addFiles} />
          </div>
        </div>
        {rows.length ? (
          <>
            <div className={style.batchSummary} role="status">
              <span>{formatMessage({ id: 'batchCountAll' }, { count: rows.length })}</span>
              {summary.map(([id, count]) => (
                <span key={id}>{formatMessage({ id }, { count })}</span>
              ))}
            </div>
            <BatchRows rows={view} disabled={submitting} formatMessage={formatMessage} onPatch={patchRow} onRemove={key => updateRows(list => list.filter(row => row.key !== key))} onRetry={processRow} />
          </>
        ) : null}
      </div>
    </Modal>
  );
});

export default BatchUpload;
