import { Button, Flex } from 'antd';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import MailTemplateEditor from './MailTemplateEditor';
import { hasTextQuestions } from './JobCreateWizard';

const JobFields = ({ FormInfo, modelOptions, digitalOptions, locked, parsing, onParseJd, apis }) => {
  const { formatMessage } = useIntl();
  const { Input, TextArea, Select, InputNumber, Switch } = FormInfo.fields;
  const { useFormContext } = FormInfo;
  const { openApi, formData } = useFormContext();
  const modelId = formData?.questionModelId;
  const digitalId = formData?.digitalId;
  const { data: modelDetail } = useFetch(apis && modelId && digitalId ? Object.assign({}, apis.talentSaas.tenant.ta.modelDetail, { params: { id: modelId, digitalId } }) : { auto: false });
  const showAnswerOrder = hasTextQuestions(modelDetail?.questions);

  return (
    <Flex vertical gap={12}>
      <FormInfo
        title={formatMessage({ id: 'jobProfile' })}
        column={1}
        list={[
          <TextArea name="jd" label={formatMessage({ id: 'jd' })} rule="LEN-0-20000" block />,
          <Input name="name" label={formatMessage({ id: 'name' })} rule="REQ LEN-0-100" />,
          <Input name="department" label={formatMessage({ id: 'department' })} />,
          <Input name="location" label={formatMessage({ id: 'location' })} />,
          <Input name="ownerName" label={formatMessage({ id: 'owner' })} />,
          <Input name="ownerEmail" label={formatMessage({ id: 'email' })} rule="EMAIL" />,
          <Input name="deadline" label={formatMessage({ id: 'deadline' })} />
        ]}
      />
      <Button
        loading={parsing}
        onClick={async () => {
          const fields = openApi.getFields(['jd']);
          const parsed = await onParseJd(fields?.jd ?? fields);
          if (!parsed) {
            return;
          }
          openApi.setFields(
            [
              parsed.name ? { name: 'name', value: parsed.name } : null,
              parsed.department ? { name: 'department', value: parsed.department } : null,
              parsed.location ? { name: 'location', value: parsed.location } : null,
              parsed.minYears != null ? { name: 'minYears', value: parsed.minYears } : null,
              Array.isArray(parsed.skills) && parsed.skills.length ? { name: 'keywords', value: parsed.skills.join(', ') } : null
            ].filter(Boolean)
          );
        }}
      >
        {formatMessage({ id: 'parseJd' })}
      </Button>
      <FormInfo
        title={formatMessage({ id: 'pipeline' })}
        column={2}
        list={[
          <Switch name="screening" label={formatMessage({ id: 'screening' })} />,
          <Switch name="aiInterview" label={formatMessage({ id: 'aiInterview' })} disabled={locked} />,
          <Switch name="interview" label={formatMessage({ id: 'interview' })} />,
          <Switch name="offer" label={formatMessage({ id: 'offer' })} />,
          <Switch name="hired" label={formatMessage({ id: 'hired' })} />
        ]}
      />
      <FormInfo
        title={formatMessage({ id: 'aiInterview' })}
        column={1}
        list={[
          <Select name="questionModelId" label={formatMessage({ id: 'model' })} options={modelOptions} disabled={locked} />,
          <Select name="digitalId" label={formatMessage({ id: 'digital' })} options={digitalOptions} disabled={locked} />,
          <Select
            name="language"
            label={formatMessage({ id: 'language' })}
            disabled={locked}
            options={[
              { label: 'zh-CN', value: 'zh-CN' },
              { label: 'en-US', value: 'en-US' }
            ]}
          />,
          showAnswerOrder ? (
            <Select
              name="answerOrder"
              label={formatMessage({ id: 'answerOrder' })}
              disabled={locked}
              options={[
                { label: formatMessage({ id: 'answerVideo' }), value: 'video' },
                { label: formatMessage({ id: 'answerVideoFirst' }), value: 'video_first' }
              ]}
            />
          ) : null,
          <InputNumber name="abilitySoft" label={formatMessage({ id: 'abilitySoft' })} disabled={locked} />,
          <InputNumber name="abilityHard" label={formatMessage({ id: 'abilityHard' })} disabled={locked} />,
          <InputNumber name="abilityOral" label={formatMessage({ id: 'abilityOral' })} disabled={locked} />,
          <Switch name="autoSendPersonalReport" label={formatMessage({ id: 'candidateReport' })} disabled={locked} />,
          <Switch name="ownerDigest" label={formatMessage({ id: 'ownerDigest' })} />
        ].filter(Boolean)}
      />
      <FormInfo
        title={formatMessage({ id: 'screening' })}
        column={1}
        list={[
          <InputNumber name="minYears" label={formatMessage({ id: 'minYears' })} />,
          <Input name="keywords" label={formatMessage({ id: 'keywords' })} />,
          <Input name="education" label={formatMessage({ id: 'education' })} />,
          <Switch name="passToAi" label={formatMessage({ id: 'screeningPassToAi' })} />,
          <Switch name="failArchive" label={formatMessage({ id: 'screeningFailArchive' })} />
        ]}
      />
      <FormInfo title={formatMessage({ id: 'humanTemplate' })} column={1} list={[]} />
      <MailTemplateEditor language={formData.language} jobName={formData.name} />
      <FormInfo title={formatMessage({ id: 'laterStages' })} column={2} list={[<Switch name="offerEnabled" label={formatMessage({ id: 'offerEnabled' })} />, <Switch name="hiredEnabled" label={formatMessage({ id: 'hiredEnabled' })} />]} />
    </Flex>
  );
};

export default JobFields;
