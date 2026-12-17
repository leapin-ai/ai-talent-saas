import { useMemo, useState } from 'react';
import { App, Button, Flex, Spin, Upload } from 'antd';
import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';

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

const downloadBase64 = (contentBase64, filename) => {
  const link = document.createElement('a');
  link.href = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${contentBase64}`;
  link.download = filename || 'employee-import-template.xlsx';
  link.click();
};

const EmployeeImportModal = createWithRemoteLoader({
  modules: ['components-core:Modal', 'components-core:Global@usePreset', 'components-core:TablePage@Table']
})(({ remoteModules, apis, onCancel, onSuccess }) => {
  const [Modal, usePreset, Table] = remoteModules;
  const { ajax } = usePreset();
  const { formatMessage, locale } = useIntl();
  const { message } = App.useApp();
  const [fileName, setFileName] = useState();
  const [previewRows, setPreviewRows] = useState([]);
  const [resultErrors, setResultErrors] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const previewColumns = useMemo(
    () => [
      { name: 'name', title: formatMessage({ id: 'employee.name' }), width: 100, fixed: 'left' },
      { name: 'email', title: formatMessage({ id: 'employee.email' }), width: 180, getValueOf: item => item.email || '-' },
      { name: 'phone', title: formatMessage({ id: 'employee.phone' }), width: 120, getValueOf: item => item.phone || '-' },
      { name: 'gender', title: formatMessage({ id: 'employee.gender' }), width: 72, getValueOf: item => item.gender || '-' },
      { name: 'status', title: formatMessage({ id: 'employee.status' }), width: 96, getValueOf: item => item.status || '-' },
      { name: 'department', title: formatMessage({ id: 'employee.department' }), getValueOf: item => item.department || '-' },
      { name: 'position', title: formatMessage({ id: 'employee.position' }), width: 120, getValueOf: item => item.position || '-' },
      {
        name: 'error',
        title: formatMessage({ id: 'employee.import.col.error' }),
        width: 220,
        fixed: 'right',
        getValueOf: item => item.error || item.warning || '-'
      }
    ],
    [formatMessage]
  );

  const errorColumns = useMemo(
    () => [
      { name: 'name', title: formatMessage({ id: 'employee.name' }), width: 100 },
      { name: 'email', title: formatMessage({ id: 'employee.email' }), width: 180, getValueOf: item => item.email || '-' },
      { name: 'phone', title: formatMessage({ id: 'employee.phone' }), width: 120, getValueOf: item => item.phone || '-' },
      { name: 'reason', title: formatMessage({ id: 'employee.import.col.error' }), getValueOf: item => item.reason || '-' }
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

  const validCount = previewRows.filter(row => !row.error).length;
  const previewErrorCount = previewRows.filter(row => !!row.error).length;

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const { data: resData } = await ajax(
        Object.assign({}, apis.importTemplate, {
          params: { locale }
        })
      );
      if (resData.code !== 0) {
        throw new Error(resData.msg || formatMessage({ id: 'employee.import.templateFailed' }));
      }
      downloadBase64(resData.data.contentBase64, resData.data.filename);
    } catch (e) {
      message.error(e.message || formatMessage({ id: 'employee.import.templateFailed' }));
    } finally {
      setDownloading(false);
    }
  };

  const beforeUpload = file => {
    setPreviewLoading(true);
    setResultErrors([]);
    (async () => {
      try {
        const contentBase64 = await readFileAsBase64(file);
        const { data: resData } = await ajax(
          Object.assign({}, apis.importPreview, {
            data: {
              file: { contentBase64, filename: file.name }
            }
          })
        );
        if (resData.code !== 0) {
          throw new Error(resData.msg || formatMessage({ id: 'employee.import.previewFailed' }));
        }
        setFileName(file.name);
        setPreviewRows(resData.data?.rows || []);
        message.success(formatMessage({ id: 'employee.import.fileSelected' }, { name: file.name }));
      } catch (e) {
        setFileName(undefined);
        setPreviewRows([]);
        message.error(e.message || formatMessage({ id: 'employee.import.previewFailed' }));
      } finally {
        setPreviewLoading(false);
      }
    })();
    return false;
  };

  return (
    <Modal
      open
      title={formatMessage({ id: 'employee.import.title' })}
      size="large"
      confirmText={formatMessage({ id: 'employee.import.confirm' })}
      cancelText={formatMessage({ id: 'employee.import.cancel' })}
      onClose={onCancel}
      onConfirm={async () => {
        if (!previewRows.length) {
          message.error(formatMessage({ id: 'employee.import.fileRequired' }));
          return false;
        }
        if (!validCount) {
          message.error(formatMessage({ id: 'employee.import.noValidRows' }));
          return false;
        }
        setSubmitting(true);
        try {
          const { data: resData } = await ajax(
            Object.assign({}, apis.importBatch, {
              data: { rows: previewRows }
            })
          );
          if (resData.code !== 0) {
            throw new Error(resData.msg || formatMessage({ id: 'employee.import.batchFailed' }));
          }
          const createdCount = resData.data?.createdCount || 0;
          const errors = resData.data?.errors || [];
          setResultErrors(errors);
          if (errors.length) {
            message.warning(formatMessage({ id: 'employee.import.partialSuccess' }, { created: createdCount, failed: errors.length }));
            if (createdCount > 0 && typeof onSuccess === 'function') {
              onSuccess({ createdCount, errors });
            }
            return false;
          }
          message.success(formatMessage({ id: 'employee.import.success' }, { count: createdCount }));
          if (typeof onSuccess === 'function') {
            onSuccess({ createdCount, errors });
          }
          if (typeof onCancel === 'function') {
            onCancel();
          }
          return false;
        } catch (e) {
          message.error(e.message || formatMessage({ id: 'employee.import.batchFailed' }));
          return false;
        } finally {
          setSubmitting(false);
        }
      }}
    >
      <Flex vertical gap={12}>
        <Flex justify="flex-end">
          <Button type="link" size="small" icon={<DownloadOutlined />} loading={downloading} onClick={downloadTemplate}>
            {formatMessage({ id: 'employee.import.downloadTemplate' })}
          </Button>
        </Flex>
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
          <p className="ant-upload-text">{formatMessage({ id: 'employee.import.uploadText' })}</p>
          <p className="ant-upload-hint">
            {fileName
              ? formatMessage({ id: 'employee.import.fileReady' }, { name: fileName })
              : formatMessage({ id: 'employee.import.uploadHint' })}
          </p>
        </Upload.Dragger>
        {previewRows.length > 0 ? (
          <div>
            <div style={{ marginBottom: 8 }}>
              {formatMessage({ id: 'employee.import.previewTitle' }, { count: previewRows.length, valid: validCount, error: previewErrorCount })}
            </div>
            <Table
              name="employee-import-preview"
              rowKey="id"
              size="small"
              controllerOpen={false}
              dataSource={previewData}
              columns={previewColumns}
              pagination={previewRows.length > 10 ? { pageSize: 10 } : false}
              scroll={{ x: 1100 }}
            />
          </div>
        ) : null}
        {resultErrors.length > 0 ? (
          <div>
            <div style={{ marginBottom: 8 }}>{formatMessage({ id: 'employee.import.errorTitle' }, { count: resultErrors.length })}</div>
            <Table
              name="employee-import-errors"
              rowKey="id"
              size="small"
              controllerOpen={false}
              dataSource={errorData}
              columns={errorColumns}
              pagination={resultErrors.length > 10 ? { pageSize: 10 } : false}
              scroll={{ x: 800 }}
            />
          </div>
        ) : null}
      </Flex>
    </Modal>
  );
});

export default EmployeeImportModal;
