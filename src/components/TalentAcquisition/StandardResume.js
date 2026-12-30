import { Button } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIsMobile } from '@kne/responsive-utils';
import ResponsiveTooltip from '../../commons/ResponsiveTooltip';
import style from './standardResume.module.scss';
import panelStyle from './style.module.scss';

const DEGREE_LABEL = {
  10: 'resumeDegreeJunior',
  20: 'resumeDegreeSecondary',
  30: 'resumeDegreeHighSchool',
  40: 'resumeDegreeCollege',
  50: 'resumeDegreeUndergraduate',
  60: 'resumeDegreeMaster',
  70: 'resumeDegreePhd',
  75: 'resumeDegreePostdoc',
  999: 'resumeDegreeOther'
};

const textOf = value => (value == null ? '' : String(value).trim());

export const selectText = value => {
  if (value == null || value === '') {
    return '';
  }
  if (Array.isArray(value)) {
    return value.map(selectText).filter(Boolean).join('/');
  }
  if (typeof value === 'object') {
    return textOf(value.name || value.label || value.cityName || value.fullName || value.value);
  }
  return textOf(value);
};

const selectFormValue = (value, multiple) => {
  if (value && typeof value === 'object') {
    return value;
  }
  const parts = selectText(value)
    .split(/[/，,]/)
    .map(item => item.trim())
    .filter(Boolean);
  if (!parts.length) {
    return undefined;
  }
  const items = parts.map(text => ({ value: text, label: text, name: text }));
  return multiple ? items : items[0];
};

const phoneOf = value => {
  if (value && typeof value === 'object') {
    return textOf(value.phone || value.number || value.value);
  }
  return textOf(value);
};

const monthOf = value => {
  const text = textOf(value);
  if (!text) {
    return '';
  }
  const matched = text.match(/^(\d{4})[-./年](\d{1,2})/);
  if (!matched) {
    return text.slice(0, 7);
  }
  return `${matched[1]}.${matched[2].padStart(2, '0')}`;
};

const rangeOf = (item, formatMessage) => {
  const start = monthOf(item?.startDate);
  const end = item?.sofar || textOf(item?.endDate) === '至今' ? formatMessage({ id: 'resumeSofar' }) : monthOf(item?.endDate);
  if (start && end) {
    return `${start} - ${end}`;
  }
  return start || end || '';
};

const degreeOf = (degree, formatMessage) => {
  const key = DEGREE_LABEL[Number(degree)];
  return key ? formatMessage({ id: key }) : '';
};

const listOf = value => (Array.isArray(value) ? value : []);

const itemOf = (value, key) => (value && typeof value === 'object' ? value : { [key]: textOf(value) });

const isSofarValue = value => {
  const text = textOf(value);
  return value === true || text === 'sofar' || text === 'soFar' || text === '至今' || text === 'Present';
};

const monthValue = value => {
  const shown = monthOf(value);
  const matched = shown.match(/^(\d{4})\.(\d{2})$/);
  return matched ? `${matched[1]}-${matched[2]}` : textOf(value);
};

const dateForm = item => {
  const sofar = item?.sofar === true || isSofarValue(item?.endDate);
  const start = monthValue(item?.startDate);
  const end = sofar ? 'sofar' : monthValue(item?.endDate);
  const time = [];
  if (start) {
    time.push(start);
  }
  if (start && end) {
    time.push(end);
  }
  return Object.assign({}, item, {
    time: time.length ? time : undefined
  });
};

const withDates = (formData, prev = {}) => {
  const time = Array.isArray(formData.time) ? formData.time : [];
  const startDate = monthValue(time[0]);
  const sofar = isSofarValue(time[1]) || (Boolean(startDate) && !textOf(time[1]));
  const next = Object.assign({}, prev, formData, {
    startDate,
    endDate: sofar ? '' : monthValue(time[1]),
    sofar
  });
  delete next.time;
  return next;
};

const mergeListItem = (list, index, item) => {
  const next = [...listOf(list)];
  if (index >= 0 && index < next.length) {
    next[index] = Object.assign({}, next[index], item);
    return next;
  }
  return [...next, item];
};

const Meta = ({ items }) => {
  const visible = items.filter(([, value]) => value);
  if (!visible.length) {
    return null;
  }
  return (
    <div className={style.resumeMeta}>
      {visible.map(([label, value]) => (
        <span key={label} className={style.resumeMetaItem}>
          <span className={style.resumeMetaLabel}>{label}</span>
          <span className={style.resumeMetaValue}>{value}</span>
        </span>
      ))}
    </div>
  );
};

const ItemHead = ({ title, time }) => (
  <div className={style.resumeItemHead}>
    <span className={style.resumeItemTitle}>{title || '-'}</span>
    {time ? <span className={style.resumeItemTime}>{time}</span> : null}
  </div>
);

const TextBlock = ({ label, content }) =>
  content ? (
    <div className={style.resumeText}>
      {label ? <div className={style.resumeTextLabel}>{label}</div> : null}
      <div className={style.resumeTextContent}>{content}</div>
    </div>
  ) : null;

const ActionButton = ({ title, danger, icon, onClick }) => (
  <ResponsiveTooltip title={title}>
    <Button type="text" className={`${style.actionBtn} ${danger ? style.actionDanger : ''}`} icon={icon} aria-label={title} onClick={onClick} />
  </ResponsiveTooltip>
);

const Section = ({ title, color, icon, Icon, extra, children }) =>
  children || extra ? (
    <section className={`${style.module} ${style[color] || ''}`}>
      <div className={style.moduleHeader}>
        {icon && Icon ? (
          <span className={style.sectionIcon}>
            <Icon colorful size={18} type={icon} />
          </span>
        ) : null}
        <span className={style.title}>{title}</span>
        {extra}
      </div>
      {children}
    </section>
  ) : null;

const degreeFormValue = degree => (degree == null || degree === '' ? undefined : Number(degree));
const degreeSaveValue = degree => (degree == null || degree === '' ? '' : Number(degree));

const enumOptions = options => (options || []).filter(item => item.description).map(item => ({ label: item.description, value: item.value }));

export const basicFields = ({ FormInfo, Enum, formatMessage }) => {
  const { Input, Select, PhoneNumber, AddressSelect } = FormInfo.fields;
  const t = id => formatMessage({ id });
  return [
    <Input name="name" label={t('resumeName')} rule="REQ LEN-0-100" />,
    <Enum moduleName="gender">{options => <Select name="gender" label={t('resumeGender')} options={enumOptions(options)} />}</Enum>,
    <PhoneNumber name="phone" label={t('resumePhone')} format="string" />,
    <Input name="email" label={t('resumeEmail')} rule="EMAIL LEN-0-100" />,
    <AddressSelect name="city" label={t('resumeCity')} single />,
    <Enum moduleName="degreeEnum">{options => <Select name="degree" label={t('resumeDegree')} options={enumOptions(options)} />}</Enum>
  ];
};

export const basicFormOf = resume => ({
  name: textOf(resume?.name) || undefined,
  gender: resume?.gender || undefined,
  phone: phoneOf(resume?.phone) || undefined,
  email: textOf(resume?.email) || undefined,
  city: selectFormValue(resume?.city),
  degree: degreeFormValue(resume?.degree)
});

export const basicSaveOf = values => ({
  name: textOf(values.name),
  gender: values.gender || '',
  phone: phoneOf(values.phone),
  email: textOf(values.email),
  city: selectText(values.city),
  degree: degreeSaveValue(values.degree)
});

const StandardResume = createWithRemoteLoader({
  modules: ['components-core:Image.Avatar', 'components-core:Icon', 'components-core:FormInfo', 'components-core:Enum']
})(({ remoteModules, data = {}, fallback = {}, formatMessage, editable, part, collapseEmpty, formModal, confirmModal, onSave }) => {
  const [Avatar, Icon, FormInfo, Enum] = remoteModules;
  const isMobile = useIsMobile();
  const canEdit = !!(editable && formModal && onSave);
  const { Input, TextArea, DatePickerToday, Select, AddressSelect, IndustrySelect } = FormInfo.fields;
  const t = (id, values) => formatMessage({ id }, values);
  // 只展示简历内容时，城市归基本信息管
  const withCity = part !== 'detail';
  const resume = data && typeof data === 'object' ? data : {};
  const name = textOf(resume.name) || textOf(fallback.name);
  const email = textOf(resume.email) || textOf(fallback.email);
  const phone = phoneOf(resume.phone) || phoneOf(fallback.phone);
  const gender = resume.gender === 'M' ? t('resumeGenderMale') : resume.gender === 'F' ? t('resumeGenderFemale') : '';
  const cityText = selectText(resume.city);
  const industryText = selectText(resume.expectIndustry);
  const profile = [gender, cityText, degreeOf(resume.degree, formatMessage), textOf(resume.expectJob)].filter(Boolean);
  const contact = [phone, email].filter(Boolean);
  const intention = [textOf(resume.expectJob), industryText].filter(Boolean);
  const hasIntention = intention.length || textOf(resume.expectSalary) || textOf(resume.currentStatus) || textOf(resume.applyJob) || (withCity && cityText) || textOf(resume.address);

  const savePatch = async patch => {
    const saved = await onSave(Object.assign({}, resume, patch));
    return saved !== false;
  };

  const openForm = ({ title, size = 'default', column = 2, formData, list, onSubmit }) => {
    const modalApi = formModal({
      title,
      size,
      formProps: {
        data: formData,
        onSubmit: async values => {
          const saved = await onSubmit(values);
          if (saved) {
            modalApi.close();
          }
          return saved;
        }
      },
      children: (
        <div className={style.resumeForm}>
          <FormInfo column={column} list={list} />
        </div>
      )
    });
  };

  const textField = (fieldName, label, props) => <Input name={fieldName} label={t(label)} rule="LEN-0-100" {...props} />;
  const longTextField = (fieldName, label) => <TextArea name={fieldName} label={t(label)} block rule="LEN-0-2000" autoSize={{ minRows: 4, maxRows: 10 }} />;
  const degreeField = () => (
    <Enum moduleName="degreeEnum">{options => <Select name="degree" label={t('resumeDegree')} options={(options || []).filter(item => item.description).map(item => ({ label: item.description, value: item.value }))} />}</Enum>
  );
  const periodField = () => <DatePickerToday name="time" label={t('resumePeriod')} picker="month" placeholder={[t('resumeStartDate'), t('resumeEndDate')]} soFarText={t('resumeSofar')} soFarValue="sofar" interceptor="date-range-string" />;
  const required = { rule: 'REQ LEN-0-100' };

  const editBasic = () =>
    openForm({
      title: t('resumeEditBasic'),
      formData: basicFormOf(Object.assign({}, resume, { name, phone, email })),
      list: basicFields({ FormInfo, Enum, formatMessage }),
      onSubmit: values => savePatch(basicSaveOf(values))
    });

  const editIntention = () =>
    openForm({
      title: t('resumeEditIntention'),
      formData: {
        expectJob: textOf(resume.expectJob),
        applyJob: textOf(resume.applyJob),
        expectIndustry: selectFormValue(resume.expectIndustry, true),
        expectSalary: textOf(resume.expectSalary),
        currentStatus: textOf(resume.currentStatus),
        city: selectFormValue(resume.city),
        address: textOf(resume.address)
      },
      list: [
        textField('expectJob', 'resumeExpectJob'),
        textField('applyJob', 'resumeApplyJob'),
        <IndustrySelect name="expectIndustry" label={t('resumeExpectIndustry')} maxLength={3} />,
        textField('expectSalary', 'resumeExpectSalary'),
        textField('currentStatus', 'resumeCurrentStatus'),
        withCity ? <AddressSelect name="city" label={t('resumeCity')} single /> : null,
        textField('address', 'resumeAddress', { rule: 'LEN-0-200', block: true })
      ].filter(Boolean),
      onSubmit: values =>
        savePatch(
          Object.assign(
            {
              expectJob: textOf(values.expectJob),
              applyJob: textOf(values.applyJob),
              expectIndustry: selectText(values.expectIndustry),
              expectSalary: textOf(values.expectSalary),
              currentStatus: textOf(values.currentStatus),
              address: textOf(values.address)
            },
            withCity ? { city: selectText(values.city) } : {}
          )
        )
    });

  const simpleSection = (key, title, detailKey, nameLabel, detailLabel, color) => ({
    key,
    title,
    color,
    compact: true,
    nameKey: 'name',
    detailKey,
    fields: () => [textField('name', nameLabel, required), textField(detailKey, detailLabel)],
    toForm: item => item,
    toSave: values => ({ name: textOf(values.name), [detailKey]: textOf(values[detailKey]) })
  });

  const sections = [
    {
      key: 'educationList',
      title: 'resumeSectionEducation',
      color: 'orange',
      icon: 'icon-color-jianli-jiaoyujingli',
      nameKey: 'college',
      fields: () => [textField('college', 'resumeCollege', required), textField('major', 'resumeMajor'), degreeField(), periodField()],
      toForm: item => dateForm(Object.assign({}, item, { degree: degreeFormValue(item.degree) })),
      toSave: values => withDates(Object.assign({}, values, { degree: degreeSaveValue(values.degree) })),
      render: item => (
        <Meta
          items={[
            [t('resumeDegree'), degreeOf(item.degree, formatMessage)],
            [t('resumeMajor'), textOf(item.major)]
          ]}
        />
      )
    },
    {
      key: 'workList',
      title: 'resumeSectionWork',
      color: 'green',
      icon: 'icon-color-jianli-gongzuojingli',
      nameKey: 'company',
      fields: () => [
        textField('company', 'resumeCompany', Object.assign({ block: true }, required)),
        textField('position', 'resumePosition'),
        textField('department', 'resumeDepartment'),
        textField('salary', 'resumeSalary'),
        periodField(),
        longTextField('content', 'resumeWorkContent'),
        longTextField('description', 'resumeCompanyDescription')
      ],
      toForm: dateForm,
      toSave: values => withDates(values),
      render: item => {
        const content = textOf(item.content);
        const description = textOf(item.description);
        return (
          <>
            <Meta
              items={[
                [t('resumePosition'), textOf(item.position)],
                [t('resumeSalary'), textOf(item.salary)],
                [t('resumeDepartment'), textOf(item.department)]
              ]}
            />
            <TextBlock label={t('resumeWorkContent')} content={content || description} />
            <TextBlock label={t('resumeCompanyDescription')} content={content && content !== description ? description : ''} />
          </>
        );
      }
    },
    {
      key: 'projectList',
      title: 'resumeSectionProject',
      color: 'blue',
      icon: 'icon-color-jianli-xiangmujingli',
      nameKey: 'name',
      fields: () => [
        textField('name', 'resumeProjectName', required),
        periodField(),
        textField('company', 'resumeCompany'),
        textField('position', 'resumePosition'),
        longTextField('content', 'resumeContent'),
        longTextField('responsibility', 'resumeResponsibility')
      ],
      toForm: dateForm,
      toSave: values => withDates(values),
      render: item => (
        <>
          <Meta
            items={[
              [t('resumeCompany'), textOf(item.company)],
              [t('resumePosition'), textOf(item.position)]
            ]}
          />
          <TextBlock label={t('resumeContent')} content={textOf(item.content)} />
          <TextBlock label={t('resumeResponsibility')} content={textOf(item.responsibility)} />
        </>
      )
    },
    {
      key: 'trainingList',
      title: 'resumeSectionTraining',
      color: 'orange',
      nameKey: 'name',
      fields: () => [textField('name', 'resumeTrainingName', Object.assign({ block: true }, required)), textField('certificate', 'resumeTrainingCertificate'), periodField(), longTextField('content', 'resumeContent')],
      toForm: dateForm,
      toSave: values => withDates(values),
      render: item => (
        <>
          <Meta items={[[t('resumeTrainingCertificate'), textOf(item.certificate)]]} />
          <TextBlock label={t('resumeContent')} content={textOf(item.content)} />
        </>
      )
    },
    simpleSection('skillList', 'resumeSectionSkill', 'level', 'resumeSkillName', 'resumeSkillLevel', 'green'),
    simpleSection('languageList', 'resumeSectionLanguage', 'level', 'resumeLanguageName', 'resumeLanguageLevel', 'blue'),
    simpleSection('certificateList', 'resumeSectionCertificate', 'type', 'resumeCertificateName', 'resumeCertificateType', 'orange')
  ];

  if (!canEdit && !name && !profile.length && !contact.length && !hasIntention && !sections.some(section => listOf(resume[section.key]).length)) {
    return <div className={panelStyle.empty}>{t('empty')}</div>;
  }

  const emptyText = canEdit ? <div className={style.resumeEmpty}>{t('resumeEmptySection')}</div> : null;

  const editButton = (title, onClick) =>
    canEdit ? (
      <div className={style.actions}>
        <ActionButton title={title} icon={<EditOutlined />} onClick={onClick} />
      </div>
    ) : null;

  const modalPropsOf = ({ compact }) => ({ size: compact ? 'small' : 'default', column: compact ? 1 : 2 });

  const addItem = section =>
    openForm({
      ...modalPropsOf(section),
      title: t('resumeAdd', { title: t(section.title) }),
      formData: {},
      list: section.fields(),
      onSubmit: values => savePatch({ [section.key]: [...listOf(resume[section.key]).map(item => itemOf(item, section.nameKey)), section.toSave(values)] })
    });

  const collapsed = !!(collapseEmpty && canEdit);
  const isEmptySection = section => !listOf(resume[section.key]).length;
  const addable = collapsed
    ? [
        ...(hasIntention ? [] : [{ key: 'intention', title: 'resumeSectionIntention', onClick: editIntention }]),
        ...sections.filter(isEmptySection).map(section => ({ key: section.key, title: section.title, onClick: () => addItem(section) }))
      ]
    : [];

  const renderSection = section => {
    const { key, color, icon, compact, nameKey, detailKey } = section;
    const title = t(section.title);
    const list = listOf(resume[key]).map(item => itemOf(item, nameKey));
    const modalProps = modalPropsOf(section);

    const itemActions = (item, index) => {
      if (!canEdit) {
        return null;
      }
      const itemTitle = textOf(item[nameKey]) || title;
      return (
        <div className={style.actions}>
          <ActionButton
            title={t('resumeEdit')}
            icon={<EditOutlined />}
            onClick={() =>
              openForm({
                ...modalProps,
                title: t('resumeEditSection', { title }),
                formData: section.toForm(item),
                list: section.fields(),
                onSubmit: values => savePatch({ [key]: mergeListItem(list, index, section.toSave(values)) })
              })
            }
          />
          <ActionButton
            danger
            title={t('resumeDelete')}
            icon={<DeleteOutlined />}
            onClick={() =>
              confirmModal?.({
                title: t('resumeDeleteConfirm', { title: itemTitle }),
                danger: true,
                onConfirm: () => savePatch({ [key]: list.filter((_, itemIndex) => itemIndex !== index) })
              })
            }
          />
        </div>
      );
    };

    return (
      <Section
        key={key}
        title={title}
        color={color}
        icon={icon}
        Icon={Icon}
        extra={
          canEdit ? (
            <div className={style.actions}>
              <ActionButton title={t('resumeAdd', { title })} icon={<PlusOutlined />} onClick={() => addItem(section)} />
            </div>
          ) : null
        }
      >
        {list.length ? (
          <div className={compact ? style.compactList : style.resumeList}>
            {list.map((item, index) => (
              <div key={`${item[nameKey] || key}-${index}`} className={`${compact ? style.compactItem : style.resumeItem} ${canEdit ? style.editableItem : ''}`}>
                {compact ? (
                  <div className={style.itemMain}>
                    <div className={style.compactName}>{textOf(item[nameKey]) || '-'}</div>
                    {textOf(item[detailKey]) ? <div className={style.compactDetail}>{textOf(item[detailKey])}</div> : null}
                  </div>
                ) : (
                  <div className={style.itemMain}>
                    <ItemHead title={textOf(item[nameKey])} time={rangeOf(item, formatMessage)} />
                    {section.render(item)}
                  </div>
                )}
                {itemActions(item, index)}
              </div>
            ))}
          </div>
        ) : (
          emptyText
        )}
      </Section>
    );
  };

  return (
    <div className={style.resumeDetail}>
      {part === 'detail' ? null : (
        <div className={`${style.basic} ${canEdit ? style.editableItem : ''}`}>
          <Avatar id={resume.avatar ? String(resume.avatar) : undefined} gender={resume.gender} shape="square" size={isMobile ? 52 : 86} />
          <div className={style.itemMain}>
            <div className={style.name}>
              {name || t('resumeNameUnknown')}
              {textOf(resume.nameEn) ? `(${textOf(resume.nameEn)})` : ''}
            </div>
            {profile.length ? (
              <div className={style.basicMeta}>
                {profile.map(item => (
                  <span key={item}>{item}</span>
                ))}
              </div>
            ) : null}
            {contact.length ? (
              <div className={style.basicMeta}>
                {phone ? (
                  <span>
                    {t('resumePhoneLabel')}
                    {phone}
                  </span>
                ) : null}
                {email ? (
                  <span>
                    {t('resumeEmailLabel')}
                    {email}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {editButton(t('resumeEditBasic'), editBasic)}
        </div>
      )}

      {part === 'basic' ? null : (
        <>
          {collapsed && !hasIntention ? null : (
            <Section title={t('resumeSectionIntention')} color="blue" icon="icon-color-jianli-qiuzhiyixiang" Icon={Icon} extra={editButton(t('resumeEditIntention'), editIntention)}>
              {hasIntention ? (
                <div className={style.resumeItem}>
                  <div className={style.itemMain}>
                    {intention.length ? <div className={style.resumeHighlight}>{intention.join(' · ')}</div> : null}
                    <Meta
                      items={[
                        [t('resumeApplyJob'), textOf(resume.applyJob)],
                        [t('resumeCity'), withCity ? cityText : ''],
                        [t('resumeExpectSalary'), textOf(resume.expectSalary)],
                        [t('resumeCurrentStatus'), textOf(resume.currentStatus)],
                        [t('resumeAddress'), textOf(resume.address)]
                      ]}
                    />
                  </div>
                </div>
              ) : (
                emptyText
              )}
            </Section>
          )}

          {(collapsed ? sections.filter(section => !isEmptySection(section)) : sections).map(renderSection)}
          {addable.length ? (
            <div className={style.addable}>
              {addable.map(({ key, title, onClick }) => (
                <Button key={key} type="dashed" icon={<PlusOutlined />} onClick={onClick}>
                  {t(title)}
                </Button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
});

export default StandardResume;
