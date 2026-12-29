import { App } from 'antd';
import { bindAppMessage } from './appMessage';

const BindAppMessage = () => {
  const { message } = App.useApp();
  bindAppMessage(message);
  return null;
};

export default BindAppMessage;
