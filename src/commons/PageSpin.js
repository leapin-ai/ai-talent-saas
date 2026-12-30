import { Spin } from 'antd';

/** 页面/区块级加载：水平居中，避免空 Spin + display:block 贴左 */
const PageSpin = ({ delay, padding = 80, style, className, tip, description, ...rest }) => (
  <div
    className={className}
    style={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      width: '100%',
      padding,
      boxSizing: 'border-box',
      ...style
    }}
  >
    <Spin delay={delay} description={description ?? tip} {...rest} />
  </div>
);

export default PageSpin;
