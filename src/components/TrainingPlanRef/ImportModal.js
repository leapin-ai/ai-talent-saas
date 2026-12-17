import { useMemo, useState } from 'react';
import { App, Button, Flex, Select, Spin, Upload } from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from './withLocale';
import style from './importModal.module.scss';

const readFileAsBase64 = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('read file failed'));
    reader.readAsDataURL(file);
  });

const emptyMapping = () => ({
  title: null,
  summary: null,
  tags: [],
  url: null
});

const ImportModal = createWithRemoteLoader({
  modules: ['components-core:Modal', 'components-core:Global@usePreset', 'components-core:TablePage@Table']
})(
  withLocale(({ remoteModules, apis, onCancel, onSuccess }) => {
    const [Modal, usePreset, Table] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const [fileName, setFileName] = useState();
    const [filePayload, setFilePayload] = useState(null);
    const [headers, setHeaders] = useState([]);
    const [mapping, setMapping] = useState(emptyMapping);
    const [previewRows, setPreviewRows] = useState([]);
    const [total, setTotal] = useState(0);
    const [validCount, setValidCount] = useState(0);
    const [errorCount, setErrorCount] = useState(0);
    const [resultErrors, setResultErrors] = useState([]);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const headerOptions = useMemo(() => (headers || []).map(name => ({ label: name, value: name })), [headers]);

    const previewColumns = useMemo(
      () => [
        { name: 'title', title: formatMessage({ id: 'trainingPlanRef.title' }), width: 180, fixed: 'left' },
        { name: 'summary', title: formatMessage({ id: 'trainingPlanRef.summary' }), getValueOf: item => item.summary || '-' },
        {
          name: 'tags',
          title: formatMessage({ id: 'trainingPlanRef.tags' }),
          width: 160,
          getValueOf: item => (Array.isArray(item.tags) && item.tags.length ? item.tags.join(', ') : '-')
        },
        { name: 'url', title: formatMessage({ id: 'trainingPlanRef.url' }), width: 220, getValueOf: item => item.url || '-' },
        {
          name: 'error',
          title: formatMessage({ id: 'trainingPlanRef.import.col.error' }),
          width: 180,
          fixed: 'right',
          getValueOf: item => item.error || '-'
        }
      ],
      [formatMessage]
    );

    const errorColumns = useMemo(
      () => [
        { name: 'title', title: formatMessage({ id: 'trainingPlanRef.title' }), width: 160, getValueOf: item => item.title || '-' },
        { name: 'url', title: formatMessage({ id: 'trainingPlanRef.url' }), width: 220, getValueOf: item => item.url || '-' },
        { name: 'reason', title: formatMessage({ id: 'trainingPlanRef.import.col.error' }), getValueOf: item => item.reason || '-' }
      ],
      [formatMessage]
    );

    const previewData = useMemo(
      () => previewRows.map((row, index) => Object.assign({}, row, { id: `preview-${row.rowNumber || index}` })),
      [previewRows]
    );
    const errorData = useMemo(
      () => resultErrors.map((row, index) => Object.assign({}, row, { id: `error-${row.rowNumber || index}` })),
      [resultErrors]
    );

    const applyPreviewResult = (data, name) => {
      setFileName(name);
      setHeaders(data?.headers || []);
      setMapping(
        Object.assign(emptyMapping(), data?.mapping || {}, {
          tags: Array.isArray(data?.mapping?.tags) ? data.mapping.tags : []
        })
      );
      setPreviewRows(data?.previewRows || []);
      setTotal(data?.total || 0);
      setValidCount(data?.validCount || 0);
      setErrorCount(data?.errorCount || 0);
    };

    const runPreview = async ({ contentBase64, filename, mappingOverride, skipLlm }) => {
      setPreviewLoading(true);
      setResultErrors([]);
      try {
        const body = {
          file: { contentBase64, filename }
        };
        if (skipLlm || mappingOverride) {
          body.mapping = mappingOverride || mapping;
        }
        const { data: resData } = await ajax(
          Object.assign({}, apis.importPreview, {
            data: body
          })
        );
        if (resData.code !== 0) {
          throw new Error(resData.msg || formatMessage({ id: 'trainingPlanRef.import.previewFailed' }));
        }
        applyPreviewResult(resData.data, filename);
        message.success(formatMessage({ id: 'trainingPlanRef.import.fileSelected' }, { name: filename }));
      } catch (e) {
        if (!skipLlm) {
          setFileName(undefined);
          setFilePayload(null);
          setPreviewRows([]);
          setHeaders([]);
          setMapping(emptyMapping());
          setTotal(0);
        }
        message.error(e.message || formatMessage({ id: 'trainingPlanRef.import.previewFailed' }));
      } finally {
        setPreviewLoading(false);
      }
    };

    const beforeUpload = file => {
      (async () => {
        try {
          const contentBase64 = await readFileAsBase64(file);
          setFilePayload({ contentBase64, filename: file.name });
          await runPreview({ contentBase64, filename: file.name, skipLlm: false });
        } catch (e) {
          message.error(e.message || formatMessage({ id: 'trainingPlanRef.import.previewFailed' }));
        }
      })();
      return false;
    };

    const remapPreview = () => {
      if (!filePayload?.contentBase64) {
        message.error(formatMessage({ id: 'trainingPlanRef.import.fileRequired' }));
        return;
      }
      runPreview({
        contentBase64: filePayload.contentBase64,
        filename: filePayload.filename || fileName,
        mappingOverride: mapping,
        skipLlm: true
      });
    };

    return (
      <Modal
        open
        title={formatMessage({ id: 'trainingPlanRef.import.title' })}
        size="large"
        confirmText={formatMessage({ id: 'trainingPlanRef.import.confirm' })}
        cancelText={formatMessage({ id: 'trainingPlanRef.import.cancel' })}
        onClose={onCancel}
        onConfirm={async () => {
          if (!filePayload?.contentBase64) {
            message.error(formatMessage({ id: 'trainingPlanRef.import.fileRequired' }));
            return false;
          }
          if (!validCount) {
            message.error(formatMessage({ id: 'trainingPlanRef.import.noValidRows' }));
            return false;
          }
          setSubmitting(true);
          try {
            const { data: resData } = await ajax(
              Object.assign({}, apis.importBatch, {
                data: {
                  file: filePayload,
                  mapping
                }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'trainingPlanRef.import.batchFailed' }));
            }
            const createdCount = resData.data?.createdCount || 0;
            const skippedCount = resData.data?.skippedCount || 0;
            const errors = resData.data?.errors || [];
            setResultErrors(errors);
            if (errors.length) {
              message.warning(
                formatMessage(
                  { id: 'trainingPlanRef.import.partialSuccess' },
                  { created: createdCount, skipped: skippedCount, failed: errors.length }
                )
              );
              if (createdCount > 0 && typeof onSuccess === 'function') {
                onSuccess(resData.data);
              }
              return false;
            }
            message.success(formatMessage({ id: 'trainingPlanRef.import.success' }, { created: createdCount, skipped: skippedCount }));
            if (typeof onSuccess === 'function') {
              onSuccess(resData.data);
            }
            if (typeof onCancel === 'function') {
              onCancel();
            }
            return false;
          } catch (e) {
            message.error(e.message || formatMessage({ id: 'trainingPlanRef.import.batchFailed' }));
            return false;
          } finally {
            setSubmitting(false);
          }
        }}
      >
        <Flex vertical gap={12}>
          <Upload.Dragger
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            maxCount={1}
            showUploadList={false}
            beforeUpload={beforeUpload}
            customRequest={() => {}}
            disabled={previewLoading || submitting}
            openFileDialogOnClick
          >
            <p className="ant-upload-drag-icon">{previewLoading ? <Spin /> : <InboxOutlined />}</p>
            <p className="ant-upload-text">{formatMessage({ id: 'trainingPlanRef.import.uploadText' })}</p>
            <p className="ant-upload-hint">
              {fileName
                ? formatMessage({ id: 'trainingPlanRef.import.fileReady' }, { name: fileName })
                : formatMessage({ id: 'trainingPlanRef.import.uploadHint' })}
            </p>
          </Upload.Dragger>

          {headers.length > 0 ? (
            <section className={style.section}>
              <div className={style.sectionHead}>
                <div>
                  <div className={style.sectionTitle}>{formatMessage({ id: 'trainingPlanRef.import.mappingTitle' })}</div>
                  <div className={style.sectionHint}>{formatMessage({ id: 'trainingPlanRef.import.mappingHint' })}</div>
                </div>
                <Button size="small" loading={previewLoading} disabled={submitting} onClick={remapPreview}>
                  {formatMessage({ id: 'trainingPlanRef.import.remap' })}
                </Button>
              </div>
              <div className={style.fields}>
                <div>
                  <div className={style.fieldLabel}>{formatMessage({ id: 'trainingPlanRef.import.fieldTitle' })}</div>
                  <Select
                    style={{ width: '100%' }}
                    allowClear
                    placeholder={formatMessage({ id: 'trainingPlanRef.import.none' })}
                    options={headerOptions}
                    value={mapping.title || undefined}
                    onChange={value => setMapping(prev => Object.assign({}, prev, { title: value || null }))}
                    disabled={previewLoading || submitting}
                  />
                </div>
                <div>
                  <div className={style.fieldLabel}>{formatMessage({ id: 'trainingPlanRef.import.fieldSummary' })}</div>
                  <Select
                    style={{ width: '100%' }}
                    allowClear
                    placeholder={formatMessage({ id: 'trainingPlanRef.import.none' })}
                    options={headerOptions}
                    value={mapping.summary || undefined}
                    onChange={value => setMapping(prev => Object.assign({}, prev, { summary: value || null }))}
                    disabled={previewLoading || submitting}
                  />
                </div>
                <div>
                  <div className={style.fieldLabel}>{formatMessage({ id: 'trainingPlanRef.import.fieldTags' })}</div>
                  <Select
                    mode="multiple"
                    style={{ width: '100%' }}
                    allowClear
                    placeholder={formatMessage({ id: 'trainingPlanRef.import.none' })}
                    options={headerOptions}
                    value={mapping.tags || []}
                    onChange={value => setMapping(prev => Object.assign({}, prev, { tags: value || [] }))}
                    disabled={previewLoading || submitting}
                  />
                </div>
                <div>
                  <div className={style.fieldLabel}>{formatMessage({ id: 'trainingPlanRef.import.fieldUrl' })}</div>
                  <Select
                    style={{ width: '100%' }}
                    allowClear
                    placeholder={formatMessage({ id: 'trainingPlanRef.import.none' })}
                    options={headerOptions}
                    value={mapping.url || undefined}
                    onChange={value => setMapping(prev => Object.assign({}, prev, { url: value || null }))}
                    disabled={previewLoading || submitting}
                  />
                </div>
              </div>
            </section>
          ) : null}

          {previewRows.length > 0 ? (
            <section className={style.section}>
              <div className={style.previewHead}>
                {formatMessage(
                  { id: 'trainingPlanRef.import.previewTitle' },
                  { shown: previewRows.length, total, valid: validCount, error: errorCount }
                )}
              </div>
              <Table
                name="training-plan-ref-import-preview"
                rowKey="id"
                size="small"
                controllerOpen={false}
                dataSource={previewData}
                columns={previewColumns}
                pagination={previewRows.length > 10 ? { pageSize: 10 } : false}
                scroll={{ x: 1000 }}
              />
            </section>
          ) : null}

          {resultErrors.length > 0 ? (
            <section className={style.section}>
              <div className={style.previewHead}>{formatMessage({ id: 'trainingPlanRef.import.errorTitle' }, { count: resultErrors.length })}</div>
              <Table
                name="training-plan-ref-import-errors"
                rowKey="id"
                size="small"
                controllerOpen={false}
                dataSource={errorData}
                columns={errorColumns}
                pagination={resultErrors.length > 10 ? { pageSize: 10 } : false}
                scroll={{ x: 700 }}
              />
            </section>
          ) : null}
        </Flex>
      </Modal>
    );
  })
);

export default ImportModal;
