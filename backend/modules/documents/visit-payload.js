'use strict';

/**
 * 웹(visit-card.html) 중첩 payload ↔ PDF/API 평탄 키 정규화 (REQ-JOB-008).
 * 웹: company.name, hiring.count, conditions.salary, …
 * API/PDF: company_name, hire_count, salary, … (docs/04-api-design.md)
 */

function g(obj, path) {
  if (!obj || typeof obj !== 'object') return undefined;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function str(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.filter(Boolean).map(String).join(', ');
  return String(v).trim();
}

function first(...vals) {
  for (const v of vals) {
    const s = str(v);
    if (s) return s;
  }
  return '';
}

function military(v) {
  const s = str(v);
  if (s === 'designated') return 'designated';
  if (s === 'undesignated' || s === 'not_designated') return 'undesignated';
  return s || '';
}

function employmentForm(v) {
  const s = str(v);
  if (s === 'regular' || s === 'irregular') return s;
  return s || '';
}

/**
 * @param {object} raw
 * @returns {object} flat payload suitable for PDF + submit guard
 */
function normalizeVisitPayload(raw) {
  const p = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const company = (p.company && typeof p.company === 'object') ? p.company : {};
  const hiring = (p.hiring && typeof p.hiring === 'object') ? p.hiring : {};
  const conditions = (p.conditions && typeof p.conditions === 'object') ? p.conditions : {};
  const process = (p.process && typeof p.process === 'object') ? p.process : {};
  const etc = (p.etc && typeof p.etc === 'object') ? p.etc : {};

  const welfare = Array.isArray(conditions.welfare) ? conditions.welfare
    : Array.isArray(g(p, 'conditions.welfare')) ? g(p, 'conditions.welfare')
      : [];
  const has = (code) => welfare.includes(code);
  const insurance4 = has('insurance4');

  const hrTitle = first(company.hr_title, p.recruiter_title);
  const hrName = first(company.hr_name, p.recruiter_name);
  const recruiter = [hrTitle, hrName].filter(Boolean).join(' ').trim()
    || first(p.recruiter_name);

  const prefs = [
    first(hiring.preferences, p.preferences),
    first(hiring.majors) ? `전공학과: ${first(hiring.majors)}` : '',
  ].filter(Boolean).join(' / ');

  const flat = {
    ...p,
    company_name: first(p.company_name, company.name),
    ceo_name: first(p.ceo_name, company.representative),
    biz_reg_no: first(p.biz_reg_no, company.biz_no),
    homepage: first(p.homepage, company.homepage),
    address: first(p.address, company.address),
    phone: first(p.phone, company.phone),
    fax: first(p.fax, company.fax),
    industry: first(p.industry, company.industry),
    employee_count: first(p.employee_count, company.employees),
    business_desc: first(p.business_desc, company.business),
    recruiter_name: recruiter,
    recruiter_phone: first(p.recruiter_phone, company.hr_phone),
    email: first(p.email, company.hr_email),
    military_exemption: military(first(p.military_exemption, company.military)),

    hire_count: first(p.hire_count, hiring.count),
    work_location: first(p.work_location, hiring.location),
    hire_field: first(p.hire_field, hiring.field),
    employment_form: employmentForm(first(p.employment_form, hiring.work_type)),
    job_duty: first(p.job_duty, hiring.duties),
    preferences: prefs || first(p.preferences),

    salary: first(p.salary, conditions.salary),
    work_time: first(p.work_time, conditions.hours),
    weekly_hours: first(p.weekly_hours, conditions.weekly_hours),
    daily_basic_hours: first(p.daily_basic_hours, conditions.daily_basic),
    daily_overtime_hours: first(p.daily_overtime_hours, conditions.daily_overtime),
    meal_time: first(p.meal_time, conditions.meal_break),
    welfare_other: first(p.welfare_other, conditions.welfare_other),

    ins_national_pension: p.ins_national_pension != null ? !!p.ins_national_pension : insurance4,
    ins_health: p.ins_health != null ? !!p.ins_health : insurance4,
    ins_employment: p.ins_employment != null ? !!p.ins_employment : insurance4,
    ins_industrial: p.ins_industrial != null ? !!p.ins_industrial : insurance4,
    meal_provided: p.meal_provided != null ? !!p.meal_provided : has('meal'),
    dormitory: p.dormitory != null ? !!p.dormitory : has('dorm'),
    commute_bus: p.commute_bus != null ? !!p.commute_bus : has('bus'),

    apply_period: first(p.apply_period, process.apply_period),
    apply_method: first(p.apply_method, process.apply_method),
    apply_documents: first(p.apply_documents, process.documents),
    interview_date: first(p.interview_date, process.interview_date),
    join_date: first(p.join_date, process.join_date),

    etc_notes: first(p.etc_notes, etc.note),
  };

  // keep nested for frontend re-edit
  if (Object.keys(company).length) flat.company = company;
  if (Object.keys(hiring).length) flat.hiring = hiring;
  if (Object.keys(conditions).length) flat.conditions = conditions;
  if (Object.keys(process).length) flat.process = process;
  if (Object.keys(etc).length) flat.etc = etc;

  return flat;
}

function companyNameOf(payload) {
  const p = normalizeVisitPayload(payload || {});
  return str(p.company_name);
}

module.exports = { normalizeVisitPayload, companyNameOf };
