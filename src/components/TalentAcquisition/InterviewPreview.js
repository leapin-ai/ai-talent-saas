import { createWithRemoteLoader } from '@kne/remote-loader';
import withLocale from './withLocale';
import style from './style.module.scss';

const InterviewPreviewBody = createWithRemoteLoader({
  modules: ['ai-interview-flowup:ComponentPreset', 'ai-interview-flowup:Digital@QuestionPreview', 'components-core:Global@useGlobalValue']
})(({ remoteModules, questions, apiHost }) => {
  const [ComponentPreset, QuestionPreview, useGlobalValue] = remoteModules;
  const themeToken = useGlobalValue('themeToken');
  return (
    <ComponentPreset apiHost={apiHost} themeToken={themeToken}>
      <div className={style.modelPreviewBody}>
        <QuestionPreview questions={questions} autoplayWaiting autoplayQuestion={false} autoAdvanceWithinGroup showMobileShare={false} />
      </div>
    </ComponentPreset>
  );
});

const InterviewPreview = createWithRemoteLoader({
  modules: ['components-core:Modal']
})(
  withLocale(({ remoteModules, open, title, questions, apiHost, onClose }) => {
    const [Modal] = remoteModules;
    return (
      <Modal open={open} title={title} footer={null} width={960} noPadding bodyScroll={false} destroyOnHidden className={style.modelPreviewModal} onClose={onClose}>
        {open ? <InterviewPreviewBody questions={questions} apiHost={apiHost} /> : null}
      </Modal>
    );
  })
);

export default InterviewPreview;
