export const OFFER_GROUPS = [
  { key: 'post', label: 'offerGroupPost' },
  { key: 'pay', label: 'offerGroupPay' },
  { key: 'reply', label: 'offerGroupReply' }
];

/** 发送时按候选人填写的 Offer 内容，与服务端 ta-offer-live.js 的 OFFER_FIELDS 一致 */
export const OFFER_FIELDS = [
  { name: 'department', label: 'offerDepartment', group: 'post' },
  { name: 'workLocation', label: 'offerWorkLocation', group: 'post' },
  { name: 'startDate', label: 'offerStartDate', group: 'post', date: true },
  { name: 'contractTerm', label: 'offerContractTerm', group: 'post', placeholder: 'offerContractTermEg' },
  { name: 'probation', label: 'offerProbation', group: 'post', placeholder: 'offerProbationEg' },
  { name: 'probationSalary', label: 'offerProbationSalary', group: 'pay', placeholder: 'offerSalaryEg' },
  { name: 'salary', label: 'offerSalary', group: 'pay', placeholder: 'offerSalaryEg' },
  { name: 'issueDate', label: 'offerIssueDate', group: 'reply', date: true },
  { name: 'replyDeadline', label: 'offerReplyDeadline', group: 'reply', date: true },
  { name: 'contactName', label: 'offerContactName', group: 'reply' },
  { name: 'contactInfo', label: 'offerContactInfo', group: 'reply', placeholder: 'offerContactInfoEg' }
];

/** 还没填写时在预览里显示成【名称】 */
export const offerPlaceholders = formatMessage => Object.fromEntries(OFFER_FIELDS.map(({ name, label }) => [name, `【${formatMessage({ id: label })}】`]));
