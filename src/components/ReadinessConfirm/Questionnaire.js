import { Tag } from 'antd';
import { VideoCameraOutlined } from '@ant-design/icons';
import style from './style.module.scss';

/** 视频面试题；renderAnswer 用于答卷展示时在题目下放录像与转写 */
export const InterviewList = ({ list, t, renderAnswer }) =>
  (list || []).map((item, index) => (
    <div key={item.no || index} className={style['interview']}>
      <div className={style['interview-head']}>
        <span className={style['question-no']}>{item.no}</span>
        <Tag icon={<VideoCameraOutlined />} bordered={false}>
          {t('videoAnswer')}
        </Tag>
      </div>
      <div className={style['question-text']}>{item.question}</div>
      {renderAnswer?.(item, index)}
    </div>
  ));
