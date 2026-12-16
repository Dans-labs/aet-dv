export type FieldConfig = {
  type: 'text' | 'date' | 'radio' | 'header';
  label: string;
  required?: boolean;
  options?: { label: string; value: string; toggleTextField?: boolean }[];
  toggleTextFieldLabel?: string;
  multiline?: boolean;
};

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
];
const YES_NO_DEPENDS = [...YES_NO, { label: 'It depends', value: 'it_depends', toggleTextField: true }];
const ELABORATE = 'Please elaborate';

const radio = (label: string, options = YES_NO_DEPENDS, toggleTextFieldLabel = ELABORATE): FieldConfig =>
  ({ type: 'radio', label, options, toggleTextFieldLabel, required: true });
const text = (label: string, required = false, multiline = false): FieldConfig => ({ type: 'text', label, required, multiline });
const header = (label: string): FieldConfig => ({ type: 'header', label });

export const dapFields: Record<string, FieldConfig> = {
  header1: header('General Information'),
  date: { type: 'date', label: 'Date', required: true },
  depositor: text('Depositor name', true),
  doi: text('DOI of datasets', true),
  dataManagementPlanLink: text('Data management plan link'),
  header2: header('Data Reuse Restrictions'),
  dataReuseOtherPurposes: radio('Allowed for non-research purposes?'), // yes/no/it depends. Additional textbox 'please elaborate' appears if 'it depends' is selected
  dataReuseStudents: radio('Allowed for students?'),
  dataReuseTeaching: radio('Allowed for teaching?'),
  dataReuseLimitedOrgInd: radio('Restricted to specific organisations/individuals?'),
  dataReuseCommercial: radio('Allowed for commercial use?'),
  dataReuseLimitedReg: radio('Restricted to specific regions?'),
  dataReuseMotivationReq: radio(
    'Written motivation required?',
    [{ label: 'Yes', value: 'yes', toggleTextField: true }, { label: 'No', value: 'no' }],
    'Expected content of motivation letter', // textbox appears if 'yes' is selected
  ),
  dataReusePeriod: text('Validity period'),
  dataReuseOther: text('Other agreements required'),
  dataReuseCosts: radio('Costs associated', YES_NO),
  header3: header('Access Request Processing'),
  accessRequestsDecision: text('Decision authority', true),
  accessRequestsContact: text('Contact for requests', true),
  accessRequestsAlternativeContact: text('Fallback contact', true),
  accessRequestsResponseTime: text('Guaranteed response time', true),
  header4: header('Other'),
  other: text('Additional information', false, true),
};