import { useState } from 'react';
import { App, Button, Flex, Segmented } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { BarChartOutlined, DownloadOutlined, SettingOutlined, TableOutlined } from '@ant-design/icons';
import { useIntl } from '@kne/react-intl';
import { SectionCard } from '../common';
import GridBoard from '../GridBoard';
import { resolveCell } from '../constants';
import style from '../style.module.scss';

const downloadBase64 = (contentBase64, filename) => {
  const link = document.createElement('a');
  link.href = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${contentBase64}`;
  link.download = filename || 'performance-template.xlsx';
  link.click();
};

const CellModal = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, cell, onCancel, onOk }) => {
  const [FormInfo] = remoteModules;
  const { FormModal, fields } = FormInfo;
  const { Input, TextArea } = fields;
  const { formatMessage } = useIntl();
  return (
    <FormModal open title={formatMessage({ id: 'gridCellModalTitle' })} saveText={formatMessage({ id: 'save' })} cancelText={formatMessage({ id: 'cancel' })} onClose={onCancel} formProps={{ data: cell, onSubmit: onOk }}>
      <FormInfo
        column={1}
        list={[
          <Input name="title" label={formatMessage({ id: 'gridTitle' })} rule="REQ LEN-0-50" />,
          <TextArea name="description" label={formatMessage({ id: 'traits' })} rule="LEN-0-500" rows={3} />,
          <TextArea name="recommendation" label={formatMessage({ id: 'recommendation' })} rule="LEN-0-500" rows={3} />
        ]}
      />
    </FormModal>
  );
});

const AssessmentWeightFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, readOnly, set }) => {
  const [FormInfo] = remoteModules;
  const { fields } = FormInfo;
  const { InputNumber } = fields;
  const { openApi, formData } = FormInfo.useFormContext();
  const { formatMessage } = useIntl();
  const enableManualScore = !!formData.enableManualScore;

  if (!enableManualScore) {
    return (
      <FormInfo
        column={1}
        list={[<InputNumber name="aiFixed" label={formatMessage({ id: 'aiEvaluation' })} rule="REQ" min={0} max={100} precision={0} suffix="%" disabled value={100} />]}
      />
    );
  }

  // 上：AI/人工；下：上级/平级/HR 一行；两组用分隔区拉开
  return (
    <Flex vertical gap={0} className={style['assessment-weights']}>
      <Flex gap={16} className={style['form-flat-row']}>
        <div className={style['form-flat-col']}>
          <FormInfo
            column={1}
            list={[
              <InputNumber
                name="ai"
                label={formatMessage({ id: 'aiEvaluation' })}
                rule="REQ"
                min={0}
                max={100}
                precision={0}
                suffix="%"
                disabled={readOnly}
                onChange={ai => {
                  const manual = 100 - (ai || 0);
                  openApi.setFields([{ name: 'manual', value: manual }], { runValidate: false });
                  set({ ai, manual });
                }}
              />
            ]}
          />
        </div>
        <div className={style['form-flat-col']}>
          <FormInfo
            column={1}
            list={[
              <InputNumber
                name="manual"
                label={formatMessage({ id: 'humanEvaluation' })}
                rule="REQ"
                min={0}
                max={100}
                precision={0}
                suffix="%"
                disabled={readOnly}
                onChange={manual => {
                  const ai = 100 - (manual || 0);
                  openApi.setFields([{ name: 'ai', value: ai }], { runValidate: false });
                  set({ manual, ai });
                }}
              />
            ]}
          />
        </div>
      </Flex>
      <div className={style['assessment-weights-divider']} />
      <Flex gap={16} className={style['form-flat-row']}>
        <div className={style['form-flat-col']}>
          <FormInfo
            column={1}
            list={[
              <InputNumber
                name="superior"
                label={formatMessage({ id: 'superiorWeight' })}
                rule="REQ"
                min={0}
                max={100}
                precision={0}
                suffix="%"
                disabled={readOnly}
                onChange={superior => {
                  const hr = formData.hr || 0;
                  const peer = Math.max(0, 100 - (superior || 0) - hr);
                  openApi.setFields([{ name: 'peer', value: peer }], { runValidate: false });
                  set({ superior, peer, hr });
                }}
              />
            ]}
          />
        </div>
        <div className={style['form-flat-col']}>
          <FormInfo
            column={1}
            list={[
              <InputNumber
                name="peer"
                label={formatMessage({ id: 'peerWeight' })}
                rule="REQ"
                min={0}
                max={100}
                precision={0}
                suffix="%"
                disabled={readOnly}
                onChange={peer => {
                  const hr = formData.hr || 0;
                  const superior = Math.max(0, 100 - (peer || 0) - hr);
                  openApi.setFields([{ name: 'superior', value: superior }], { runValidate: false });
                  set({ peer, superior, hr });
                }}
              />
            ]}
          />
        </div>
        <div className={style['form-flat-col']}>
          <FormInfo
            column={1}
            list={[
              <InputNumber
                name="hr"
                label={formatMessage({ id: 'hrWeight' })}
                tips={formatMessage({ id: 'hrWeightTip' })}
                rule="REQ"
                min={0}
                max={100}
                precision={0}
                suffix="%"
                disabled={readOnly}
                onChange={hr => {
                  const nextHr = hr || 0;
                  const rest = Math.max(0, 100 - nextHr);
                  const prev = (formData.superior || 0) + (formData.peer || 0);
                  const superior = prev <= 0 ? rest : Math.round(((formData.superior || 0) / prev) * rest);
                  const peer = Math.max(0, rest - superior);
                  openApi.setFields(
                    [
                      { name: 'hr', value: nextHr },
                      { name: 'superior', value: superior },
                      { name: 'peer', value: peer }
                    ],
                    { runValidate: false }
                  );
                  set({ hr: nextHr, superior, peer });
                }}
              />
            ]}
          />
        </div>
      </Flex>
    </Flex>
  );
});

/** readOnly 时用于项目详情 */
const StepAssessment = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset']
})(({ remoteModules, value, dimensionTypes, performance = {}, locale, readOnly, projectId, onChange, onPerformanceChange }) => {
  const [FormInfo, usePreset] = remoteModules;
  const { Form, fields } = FormInfo;
  const { Switch, RadioGroup } = fields;
  const { apis, ajax } = usePreset();
  const { formatMessage, locale: intlLocale } = useIntl();
  const { message } = App.useApp();
  const [activeType, setActiveType] = useState();
  const [editingIndex, setEditingIndex] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const currentType = dimensionTypes.includes(activeType) ? activeType : dimensionTypes[0];
  const gridType = String(value.gridType);
  const enablePerformance = performance.enable !== false;
  const set = patch => onChange && onChange(Object.assign({}, value, patch));
  const setPerformance = patch => onPerformanceChange && onPerformanceChange(patch);

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const { data: resData } = await ajax(
        Object.assign({}, apis.talentSaas.tenant.talentReview.exportPerformanceTemplate, {
          params: Object.assign({ scoreScale: String(performance.scoreScale || 100), locale: locale || intlLocale }, projectId ? { id: projectId } : {})
        })
      );
      if (resData.code !== 0) {
        throw new Error(resData.msg || formatMessage({ id: 'performanceTemplateFailed' }));
      }
      downloadBase64(resData.data.contentBase64, resData.data.filename);
    } catch (e) {
      message.error(e.message || formatMessage({ id: 'performanceTemplateFailed' }));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Flex vertical gap={16}>
      <Form
        key={`assessment-${value.enableManualScore ? 1 : 0}`}
        data={{
          enableManualScore: value.enableManualScore,
          ai: value.ai,
          manual: value.manual,
          superior: value.superior,
          peer: value.peer,
          hr: value.hr || 0,
          aiFixed: 100,
          gridType: value.gridType
        }}
      >
        <SectionCard
          className={style['form-flat']}
          icon={<SettingOutlined />}
          title={formatMessage({ id: 'talentReviewSettings' })}
          extra={
            <div className={style['assessment-switch']}>
              <FormInfo
                column={1}
                list={[
                  <Switch
                    name="enableManualScore"
                    label={formatMessage({ id: 'enableHumanEvaluation' })}
                    disabled={readOnly}
                    onChange={enableManualScore => set({ enableManualScore })}
                  />
                ]}
              />
            </div>
          }
        >
          <AssessmentWeightFields readOnly={readOnly} set={set} />
        </SectionCard>
      </Form>

      <SectionCard
        className={style['form-flat']}
        icon={<BarChartOutlined />}
        title={formatMessage({ id: 'performance' })}
        extra={
          <Flex gap={12} align="center">
            {!readOnly ? (
              <Button type="link" size="small" icon={<DownloadOutlined />} loading={downloading} onClick={downloadTemplate}>
                {formatMessage({ id: 'downloadTemplate' })}
              </Button>
            ) : null}
            <Form data={{ enable: enablePerformance }}>
              <FormInfo
                column={1}
                list={[
                  <Switch
                    name="enable"
                    label={formatMessage({ id: 'performanceDimension' })}
                    labelHidden
                    disabled={readOnly}
                    onChange={enable => setPerformance({ enable })}
                  />
                ]}
              />
            </Form>
          </Flex>
        }
      >
        {enablePerformance ? (
          <Form key={`score-${performance.scoreScale || 100}`} data={{ scoreScale: performance.scoreScale || 100 }}>
            <FormInfo
              column={1}
              list={[
                <RadioGroup
                  name="scoreScale"
                  label={formatMessage({ id: 'scoringMethod' })}
                  rule="REQ"
                  disabled={readOnly}
                  options={[
                    { value: 100, label: formatMessage({ id: 'scale100' }) },
                    { value: 5, label: formatMessage({ id: 'scale5' }) }
                  ]}
                  onChange={scoreScale => setPerformance({ scoreScale })}
                />
              ]}
            />
          </Form>
        ) : null}
      </SectionCard>

      <Form data={{ gridType: value.gridType }}>
        <SectionCard className={style['form-flat']} icon={<TableOutlined />} title={formatMessage({ id: 'customGrid' })}>
          <FormInfo
            column={1}
            list={[
              <RadioGroup
                name="gridType"
                label={formatMessage({ id: 'displayMode' })}
                rule="REQ"
                disabled={readOnly}
                options={[
                  { value: 9, label: formatMessage({ id: 'levels3' }) },
                  { value: 4, label: formatMessage({ id: 'levels2' }) }
                ]}
                onChange={gridType => set({ gridType })}
              />
            ]}
          />
          <div className={style['grid-preview']}>
            <div className={style['section-title']} style={{ marginBottom: 12 }}>
              {formatMessage({ id: 'gridPreview' })}
            </div>
            {dimensionTypes.length ? (
              <>
                <Segmented style={{ marginBottom: 16 }} value={currentType} onChange={setActiveType} options={dimensionTypes.map(type => ({ value: type, label: formatMessage({ id: type }) }))} />
                <GridBoard
                  gridType={value.gridType}
                  dimension={currentType}
                  dimensionLabel={formatMessage({ id: currentType })}
                  nineSquareGrid={value.nineSquareGrid}
                  locale={locale}
                  enablePerformance={enablePerformance}
                  onEdit={readOnly ? null : setEditingIndex}
                />
              </>
            ) : (
              <div className={style['muted']}>{formatMessage({ id: 'noDimension' })}</div>
            )}
          </div>
        </SectionCard>
      </Form>
      {editingIndex !== null ? (
        <CellModal
          cell={resolveCell(value.nineSquareGrid, gridType, currentType, editingIndex, locale)}
          onCancel={() => setEditingIndex(null)}
          onOk={cell => {
            const grid = value.nineSquareGrid || {};
            const dim = grid[currentType] || {};
            const cells = Object.assign({}, dim.cells?.[gridType], { [editingIndex]: cell });
            set({ nineSquareGrid: Object.assign({}, grid, { [currentType]: { cells: Object.assign({}, dim.cells, { [gridType]: cells }) } }) });
            setEditingIndex(null);
          }}
        />
      ) : null}
    </Flex>
  );
});

export default StepAssessment;
