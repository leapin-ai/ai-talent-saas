import { message as staticMessage } from 'antd';

let current = staticMessage;

export const bindAppMessage = next => {
  if (next) {
    current = next;
  }
};

const appMessage = new Proxy(
  {},
  {
    get(_target, key) {
      const value = current[key];
      return typeof value === 'function' ? value.bind(current) : value;
    }
  }
);

export default appMessage;
