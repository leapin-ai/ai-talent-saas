import { Button } from 'antd';
import message from '../../commons/appMessage';
import { createWithRemoteLoader } from '@kne/remote-loader';

const DefaultManualCompleteTask = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(({ remoteModules, data, onSuccess, children, fetchOptions, getFormInner, apis: _apis, options, ...props }) => {
  const [usePreset] = remoteModules;
  const { apis, ajax } = usePreset();

  return (
    <Button
      {...props}
      onClick={async () => {
        try {
          const { data: resData } = await ajax(
            Object.assign({}, apis.task.complete, {
              data: {
                id: data.id,
                status: 'success',
                output: {}
              }
            })
          );
          if (resData.code !== 0) {
            throw new Error(resData.msg || '完成任务失败');
          }
          message.success('任务已完成');
          onSuccess && onSuccess();
        } catch (e) {
          message.error(e.message || '完成任务失败');
        }
      }}
    >
      {children || '完成'}
    </Button>
  );
});

export const getManualTaskAction = () => DefaultManualCompleteTask;

export default DefaultManualCompleteTask;
