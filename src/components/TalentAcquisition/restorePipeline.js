import { STAGE_LABEL, pipelineStages } from './constants';
import { restoreStageOf, stageValueOf } from './helpers';

export const openRestoreModal = ({ formModal, FormInfo, formatMessage, job, defaultStage, onRestore }) => {
  const { Select } = FormInfo.fields;
  const stages = pipelineStages(job?.pipelineConfig);
  const modalApi = formModal({
    title: formatMessage({ id: 'restore' }),
    size: 'small',
    formProps: {
      data: { stage: restoreStageOf(stages, defaultStage) },
      onSubmit: async values => {
        const saved = await onRestore(stageValueOf(values.stage));
        if (saved) {
          modalApi.close();
        }
        return saved;
      }
    },
    children: <FormInfo column={1} list={[<Select name="stage" label={formatMessage({ id: 'restoreStage' })} rule="REQ" options={stages.map(value => ({ value, label: formatMessage({ id: STAGE_LABEL[value] }) }))} />]} />
  });
};
