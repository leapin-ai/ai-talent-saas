import { Tag, Typography } from 'antd';

const getColumns = ({ formatMessage }) => [
  {
    name: 'title',
    title: formatMessage({ id: 'trainingPlanRef.title' }),
    type: 'mainInfo',
    primary: true,
    ellipsis: true
  },
  {
    name: 'summary',
    title: formatMessage({ id: 'trainingPlanRef.summary' }),
    type: 'other',
    ellipsis: true,
    getValueOf: item => item.summary || '-'
  },
  {
    name: 'tags',
    title: formatMessage({ id: 'trainingPlanRef.tags' }),
    type: 'other',
    width: 220,
    getValueOf: item => {
      const tags = Array.isArray(item.tags) ? item.tags : [];
      if (!tags.length) {
        return '-';
      }
      return (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
          {tags.slice(0, 6).map(tag => (
            <Tag key={tag}>{tag}</Tag>
          ))}
          {tags.length > 6 ? <Tag>+{tags.length - 6}</Tag> : null}
        </span>
      );
    }
  },
  {
    name: 'url',
    title: formatMessage({ id: 'trainingPlanRef.url' }),
    type: 'other',
    width: 280,
    getValueOf: item =>
      item.url ? (
        <Typography.Link href={item.url} target="_blank" rel="noreferrer" ellipsis style={{ maxWidth: 260 }}>
          {item.url}
        </Typography.Link>
      ) : (
        '-'
      )
  }
];

export default getColumns;
