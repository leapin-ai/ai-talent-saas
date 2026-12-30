import { useRef, useState } from 'react';
import dayjs from 'dayjs';
import classnames from 'classnames';
import { ConfigProvider, Flex, Popover, Typography } from 'antd';
import { CalendarOutlined } from '@ant-design/icons';
import ScheduleCalendar from '@kne/react-calendar';
import '@kne/react-calendar/dist/index.css';
// 日历会带入 react-form-antd 的基础样式并盖住 components-core 的表单样式，须在其后再引一次 form-info 样式
import '@kne/form-info/dist/index.css';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { interviewRangeText } from './InterviewFeedbackFields';
import withLocale from './withLocale';
import style from './style.module.scss';

export const SCHEDULE_TIME_UNIT = 30;

const DAY_START = '08:00';
const DAY_END = '22:00';
const EMPTY_FORM_INNER = <></>;
const FORM_PROPS = { size: 'small' };

const defaultDate = value => {
  if (value?.startAt) {
    return dayjs(value.startAt).format('YYYY-MM-DD');
  }
  const now = dayjs();
  return (now.hour() >= 21 ? now.add(1, 'day') : now).format('YYYY-MM-DD');
};

const isPastDate = date => dayjs(date).isBefore(dayjs(), 'day');

const isPastSlot = ({ slot }) => slot && !dayjs(slot.end).isAfter(dayjs());

const InterviewTimeField = ({ value, onChange, className, events = [] }) => {
  const { formatMessage, locale } = useIntl();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => defaultDate(value));
  const panelRef = useRef(null);

  const handleOpenChange = next => {
    if (next) {
      setDate(defaultDate(value));
    }
    setOpen(next);
  };

  const handleCreate = (values, { start, end }) => {
    onChange({
      startAt: dayjs(start).toISOString(),
      endAt: dayjs(end).toISOString()
    });
    setOpen(false);
  };

  const content = (
    <div ref={panelRef} className={style.interviewTimePanel}>
      <ConfigProvider getPopupContainer={() => panelRef.current || document.body}>
        <ScheduleCalendar
          className={style.scheduleCalendar}
          locale={locale}
          mode="schedule"
          value={date}
          events={events}
          timeUnit={SCHEDULE_TIME_UNIT}
          timeStep={15}
          hourHeight={40}
          dayStart={DAY_START}
          dayEnd={DAY_END}
          allowMultiSelect
          formInner={EMPTY_FORM_INNER}
          formProps={FORM_PROPS}
          disabledDate={isPastDate}
          disabledDateTime={isPastSlot}
          onChange={item => setDate(dayjs(item).format('YYYY-MM-DD'))}
          onCreate={handleCreate}
          renderPanelHeader={({ date: current }) => (
            <Flex vertical gap={2}>
              <Typography.Text strong>
                {dayjs(current).format('YYYY-MM-DD')} {formatMessage({ id: 'interviewAvailableSlots' })}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {formatMessage({ id: 'interviewSelectSlots' }, { timeUnit: SCHEDULE_TIME_UNIT })}
              </Typography.Text>
            </Flex>
          )}
        />
      </ConfigProvider>
    </div>
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange} trigger="click" placement="bottomLeft" arrow={false} destroyOnHidden content={content}>
      <button type="button" className={classnames(className, style.interviewTimeValue, { [style.interviewTimeEmpty]: !value, [style.interviewTimeOpen]: open })}>
        <span>{value ? interviewRangeText(value) : formatMessage({ id: 'interviewTimePlaceholder' })}</span>
        <CalendarOutlined />
      </button>
    </Popover>
  );
};

const InterviewTime = createWithRemoteLoader({
  modules: ['components-core:FormInfo@hooks']
})(
  withLocale(({ remoteModules, ...props }) => {
    const [hooks] = remoteModules;
    const render = hooks.useOnChange(props);
    return render(InterviewTimeField);
  })
);

export default InterviewTime;
