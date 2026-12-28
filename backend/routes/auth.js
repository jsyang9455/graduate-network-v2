const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { body, validationResult } = require('express-validator');
const { auth } = require('../middleware/auth');
const { signUserToken, publicUser } = require('../lib/jwt');
const { canonicalRole } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const { writeAudit, requestIp } = require('../modules/audit');
const rbac = require('../modules/rbac');
const { normalizeBizNo, isValidBizNo } = require('../lib/bizNo');
const { CONSENT_VERSION, validateGraduateConsent } = require('../lib/privacyConsent');
const { encryptEmail, encryptPhone, emailLookup, decrypt } = require('../lib/pii');

async function usersHaveLookup() {
  const r = await query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email_lookup'`
  );
  return r.rows.length > 0;
}

async function resolveSchool({ school_id, school_name }) {
  if (school_id) {
    const found = await query(
      `SELECT id, name FROM schools WHERE id = $1 AND status = 'active'`,
      [school_id]
    );
    return found.rows[0] || null;
  }
  if (school_name && String(school_name).trim()) {
    const found = await query(
      `SELECT id, name FROM schools WHERE name = $1 AND status = 'active'`,
      [String(school_name).trim()]
    );
    return found.rows[0] || null;
  }
  return null;
}

async function attachPrimaryRole(userId, userType, schoolId) {
  const roleCode = canonicalRole({ user_type: userType });
  try {
    const role = await query('SELECT id FROM roles WHERE code = $1', [roleCode]);
    if (role.rows.length === 0) return;
    const scopedSchool = roleCode === 'system_admin' ? null : schoolId || null;
    await query(
      `INSERT INTO user_roles (user_id, role_id, school_id)
       SELECT $1, $2, $3
       WHERE NOT EXISTS (
         SELECT 1 FROM user_roles
         WHERE user_id = $1 AND role_id = $2
           AND school_id IS NOT DISTINCT FROM $3
       )`,
      [userId, role.rows[0].id, scopedSchool]
    );
  } catch (err) {
    if (err.code !== '42P01') {
      console.warn('attachPrimaryRole:', err.message);
    }
  }
}

function tokenUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    user_type: row.user_type,
    school_id: row.school_id ?? null,
    role: canonicalRole(row),
  };
}

async function upsertCompanyProfile(userId, body = {}) {
  const companyName = (body.company_name || body.name || '').trim();
  if (!companyName) return null;

  const existing = await query(
    'SELECT id FROM company_profiles WHERE user_id = $1',
    [userId]
  );
  const industry = body.industry || null;
  const companySize = body.company_size || null;
  const website = body.website || null;
  const address = body.address || null;
  const description = body.description || null;
  const foundedYear = body.founded_year || null;
  const bizNo = body.biz_no ? String(body.biz_no).replace(/\D/g, '').slice(0, 20) : null;

  if (existing.rows.length === 0) {
    const created = await query(
      `INSERT INTO company_profiles
         (user_id, company_name, industry, company_size, website, address, description, founded_year, biz_no, approval_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
       RETURNING *`,
      [userId, companyName, industry, companySize, website, address, description, foundedYear, bizNo]
    );
    return created.rows[0];
  }

  // Re-registration / reactivation: keep profile fields; reset to pending for re-review
  const updated = await query(
    `UPDATE company_profiles
     SET company_name = COALESCE($1, company_name),
         industry = COALESCE($2, industry),
         company_size = COALESCE($3, company_size),
         website = COALESCE($4, website),
         address = COALESCE($5, address),
         description = COALESCE($6, description),
         founded_year = COALESCE($7, founded_year),
         biz_no = COALESCE($8, biz_no),
         approval_status = 'pending',
         approved_at = NULL,
         approved_by = NULL,
         rejection_reason = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $9
     RETURNING *`,
    [companyName, industry, companySize, website, address, description, foundedYear, bizNo, userId]
  );
  return updated.rows[0];
}

async function savePrivacyConsent(userId, { privacy_consent, privacy_consent_items, privacy_consent_name, name }) {
  if (!privacy_consent) return;
  const checked = validateGraduateConsent(true, privacy_consent_items);
  const items = checked.ok
    ? checked.items
    : (privacy_consent_items || { personal: true, unique_id: true, disadvantage: true });
  try {
    await query(
      `UPDATE users SET
         privacy_consent_at = CURRENT_TIMESTAMP,
         privacy_consent_version = $1,
         privacy_consent_items = $2::jsonb,
         privacy_consent_name = $3
       WHERE id = $4`,
      [
        checked.version || CONSENT_VERSION,
        JSON.stringify(items),
        String(privacy_consent_name || name || '').trim() || null,
        userId,
      ]
    );
  } catch (err) {
    if (err.code !== '42703') console.warn('savePrivacyConsent:', err.message);
  }
}

// Register — public types only (REQ-IAM-006/007; no open admin)
router.post('/register', [
  body('email').isEmail().normalizeEmail(),
  body('password').if(body('user_type').not().equals('company')).isLength({ min: 8 }),
  body('name').trim().isLength({ min: 2 }),
  body('user_type').isIn(['student', 'graduate', 'teacher', 'company'])
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array(), error: 'VALIDATION', code: 'VALIDATION' });
    }

    const {
      email, name, user_type, phone, school_name, school_id,
      major, desired_job, graduation_year, department_name,
      company_name, industry, company_size, website, address, description, founded_year,
      biz_no,
      privacy_consent, privacy_consent_items, privacy_consent_name,
    } = req.body;

    // Reject privileged types even if validator is bypassed
    if (['admin', 'system_admin', 'school_admin'].includes(String(user_type))) {
      return sendError(res, 403, 'FORBIDDEN', '해당 역할로 공개 가입할 수 없습니다');
    }

    // 기업: 별도 비밀번호 없이 사업자등록번호(숫자 10자리)를 비밀번호로 사용
    let password = req.body.password;
    if (user_type === 'company') {
      if (!isValidBizNo(biz_no)) {
        return sendError(res, 400, 'VALIDATION', '올바른 사업자등록번호 10자리를 입력해주세요');
      }
      password = normalizeBizNo(biz_no);
    }

    // 졸업생·재학생·교사는 학교 필수. 기업은 가입 시 학교 없음(공고마다 게시 대상 학교 선택)
    const needsSchool = ['student', 'graduate', 'teacher'].includes(user_type);
    let school = null;
    if (needsSchool || ((school_id || school_name) && user_type !== 'company')) {
      school = await resolveSchool({ school_id, school_name });
      if (needsSchool && !school) {
        return sendError(res, 400, 'VALIDATION',
          user_type === 'graduate'
            ? '졸업(고등학교) 학교를 선택해주세요'
            : '소속 학교를 선택해주세요');
      }
    }

    // Student + graduate: graduation year (expected for students) required
    if (user_type === 'student' || user_type === 'graduate') {
      const gy = graduation_year != null && graduation_year !== ''
        ? Number(graduation_year)
        : NaN;
      if (!Number.isFinite(gy) || gy < 1980 || gy > 2040) {
        return sendError(res, 400, 'VALIDATION',
          user_type === 'student'
            ? '졸업년도(예정)를 입력해주세요'
            : '졸업년도를 입력해주세요');
      }
    }

    if (user_type === 'company' && !(company_name || name)) {
      return sendError(res, 400, 'VALIDATION', '기업명을 입력해주세요');
    }

    // 졸업생: 고졸자 후속관리(필수) + 올케어(선택) — 온라인 확인·체크
    if (user_type === 'graduate') {
      const checked = validateGraduateConsent(privacy_consent, privacy_consent_items);
      if (!checked.ok) {
        return sendError(res, 400, 'VALIDATION', checked.message);
      }
      req.body.privacy_consent_items = checked.items;
    }

    const existingUser = await query(
      'SELECT id, is_active FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      const found = existingUser.rows[0];
      if (found.is_active) {
        return sendError(res, 409, 'CONFLICT', 'Email already registered');
      }
      const password_hash = await bcrypt.hash(password, 10);

      const reColCheck = await query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'users' AND column_name IN 
           ('phone','school_name','school_id','major','desired_job','graduation_year','department_name','withdraw_reason','withdrawn_at')`
      );
      const reExistingCols = reColCheck.rows.map(r => r.column_name);

      const reOptional = {
        phone,
        school_name: user_type === 'company' ? null : (school?.name || school_name),
        school_id: school?.id || null,
        major: user_type === 'company' ? null : (major || null),
        desired_job: user_type === 'company' ? null : (desired_job || null),
        graduation_year: user_type === 'company' ? null : (graduation_year || null),
        department_name: user_type === 'company' ? null : (department_name || null)
      };
      let setClauses = ['password_hash = $1', 'name = $2', 'user_type = $3', 'is_active = true', 'updated_at = CURRENT_TIMESTAMP'];
      let updateVals = [password_hash, name, user_type];
      let pIdx = 3;

      for (const [col, val] of Object.entries(reOptional)) {
        if (reExistingCols.includes(col)) {
          pIdx++;
          setClauses.push(`${col} = $${pIdx}`);
          updateVals.push(col === 'phone' && val ? encryptPhone(val) : val);
        }
      }
      if (await usersHaveLookup()) {
        pIdx++;
        setClauses.push(`email = $${pIdx}`);
        updateVals.push(encryptEmail(email));
        pIdx++;
        setClauses.push(`email_lookup = $${pIdx}`);
        updateVals.push(emailLookup(email));
      }
      if (reExistingCols.includes('withdraw_reason')) setClauses.push('withdraw_reason = NULL');
      if (reExistingCols.includes('withdrawn_at')) setClauses.push('withdrawn_at = NULL');

      pIdx++;
      updateVals.push(found.id);

      const reResult = await query(
        `UPDATE users SET ${setClauses.join(', ')} WHERE id = $${pIdx} RETURNING *`,
        updateVals
      );
      const user = reResult.rows[0];
      await attachPrimaryRole(user.id, user.user_type, user.school_id);
      let companyProfile = null;
      if (user.user_type === 'company') {
        try {
          companyProfile = await upsertCompanyProfile(user.id, {
            company_name: company_name || name,
            industry, company_size, website, address, description, founded_year, name, biz_no,
          });
        } catch (err) {
          console.warn('company profile upsert skipped:', err.message);
        }
      }
      await savePrivacyConsent(user.id, {
        privacy_consent, privacy_consent_items, privacy_consent_name, name,
      });
      const token = signUserToken(tokenUser(user));
      return res.status(201).json({
        message: 'User registered successfully',
        user: publicUser(user),
        token,
        ...(companyProfile ? { company_profile: companyProfile } : {}),
      });
    }

    const password_hash = await bcrypt.hash(password, 10);

    const colCheck = await query(
      `SELECT column_name FROM information_schema.columns 
       WHERE table_name = 'users' AND column_name IN 
         ('phone','school_name','school_id','major','desired_job','graduation_year','department_name')`
    );
    const existingCols = colCheck.rows.map(r => r.column_name);

    const optionalFields = {
      phone,
      school_name: user_type === 'company' ? null : (school?.name || school_name),
      school_id: school?.id || null,
      major: user_type === 'company' ? null : (major || null),
      desired_job: user_type === 'company' ? null : (desired_job || null),
      graduation_year: user_type === 'company' ? null : (graduation_year || null),
      department_name: user_type === 'company' ? null : (department_name || null)
    };
    const insertCols = ['email', 'password_hash', 'name', 'user_type'];
    const insertVals = [encryptEmail(email), password_hash, name, user_type];

    for (const [col, val] of Object.entries(optionalFields)) {
      if (existingCols.includes(col)) {
        insertCols.push(col);
        insertVals.push(col === 'phone' && val ? encryptPhone(val) : val);
      }
    }
    if (await usersHaveLookup()) {
      insertCols.push('email_lookup');
      insertVals.push(emailLookup(email));
    }

    const placeholders = insertVals.map((_, i) => `$${i + 1}`).join(', ');
    const result = await query(
      `INSERT INTO users (${insertCols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      insertVals
    );

    const user = result.rows[0];
    await attachPrimaryRole(user.id, user.user_type, user.school_id);
    let companyProfile = null;
    if (user.user_type === 'company') {
      try {
        companyProfile = await upsertCompanyProfile(user.id, {
          company_name: company_name || name,
          industry, company_size, website, address, description, founded_year, name, biz_no,
        });
      } catch (err) {
        console.warn('company profile upsert skipped:', err.message);
      }
    }
    await savePrivacyConsent(user.id, {
      privacy_consent, privacy_consent_items, privacy_consent_name, name,
    });
    const refreshed = await query('SELECT * FROM users WHERE id = $1', [user.id]);
    const finalUser = refreshed.rows[0] || user;
    const token = signUserToken(tokenUser(finalUser));

    res.status(201).json({
      message: 'User registered successfully',
      user: publicUser(finalUser),
      token,
      ...(companyProfile ? { company_profile: companyProfile } : {}),
    });
  } catch (error) {
    // 같은 이메일이 동시에 가입하면 위의 SELECT 검사를 함께 통과하고 유니크 인덱스에서 걸린다
    if (error.code === '23505' && /email/.test(error.constraint || '')) {
      return sendError(res, 409, 'CONFLICT', 'Email already registered');
    }
    console.error('Register error:', error);
    res.status(500).json({ error: 'Registration failed', code: 'INTERNAL' });
  }
});

// Login
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array(), error: 'VALIDATION', code: 'VALIDATION' });
    }

    const { email, password } = req.body;

    const result = await query(
      'SELECT * FROM users WHERE email = $1 AND is_active = true',
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials', code: 'UNAUTHENTICATED' });
    }

    const user = result.rows[0];
    user.email = decrypt(user.email);
    if (user.phone) user.phone = decrypt(user.phone);

    let isMatch = await bcrypt.compare(String(password), user.password_hash);
    if (!isMatch && user.user_type === 'company') {
      const digits = normalizeBizNo(password);
      if (digits.length === 10 && digits !== String(password)) {
        isMatch = await bcrypt.compare(digits, user.password_hash);
      }
    }
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials', code: 'UNAUTHENTICATED' });
    }

    await query(
      'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
      [user.id]
    );

    const token = signUserToken(tokenUser(user));
    const safe = publicUser(user);

    let school = null;
    if (safe.school_id) {
      try {
        const s = await query(
          `SELECT id, code, name, region, status, logo_file_id
           FROM schools WHERE id = $1`,
          [safe.school_id]
        );
        if (s.rows.length) {
          const row = s.rows[0];
          school = {
            id: row.id,
            code: row.code,
            name: row.name,
            region: row.region,
            status: row.status,
            logo_file_id: row.logo_file_id,
            logo_url: row.logo_file_id ? `/api/schools/${row.id}/logo` : null,
          };
        }
      } catch (err) {
        console.warn('login school attach skipped:', err.message);
      }
    }

    res.json({
      message: 'Login successful',
      user: {
        ...safe,
        school_name: school?.name || safe.school_name || null,
        school,
        is_counselor: user.is_counselor || false
      },
      token
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed', code: 'INTERNAL' });
  }
});

// Get current user
router.get('/me', auth, async (req, res) => {
  try {
    const result = await query(
      `SELECT * FROM users WHERE id = $1 AND is_active = true`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'User not found');
    }

    const user = publicUser(result.rows[0]);
    let permissions = null;
    try {
      permissions = await rbac.permissionsFor({ ...req.user, ...user });
    } catch (err) {
      console.warn('permissions attach skipped:', err.message);
    }

    let school = null;
    if (user.school_id) {
      try {
        const s = await query(
          `SELECT id, code, name, region, status, logo_file_id
           FROM schools WHERE id = $1`,
          [user.school_id]
        );
        if (s.rows.length) {
          const row = s.rows[0];
          school = {
            id: row.id,
            code: row.code,
            name: row.name,
            region: row.region,
            status: row.status,
            logo_file_id: row.logo_file_id,
            logo_url: row.logo_file_id ? `/api/schools/${row.id}/logo` : null,
          };
        }
      } catch (err) {
        console.warn('school attach skipped:', err.message);
      }
    }

    res.json({
      user: {
        ...user,
        school_name: school?.name || user.school_name || null,
        school,
        permissions,
      },
    });
  } catch (error) {
    console.error('Get user error:', error);
    return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid token');
  }
});

// Change password — JWT required (REQ-IAM / docs/04)
router.post('/change-password', auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return sendError(res, 400, 'VALIDATION', 'Both passwords required');
    }

    if (newPassword.length < 8) {
      return sendError(res, 400, 'VALIDATION', 'New password must be at least 8 characters');
    }

    const result = await query(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'User not found');
    }

    const isMatch = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!isMatch) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Current password is incorrect');
    }

    const password_hash = await bcrypt.hash(newPassword, 10);

    await query(
      'UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [password_hash, req.user.id]
    );

    await writeAudit({
      actorId: req.user.id,
      schoolId: req.user.school_id,
      action: 'user.change_password',
      resource: `users:${req.user.id}`,
      ip: requestIp(req),
    });

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Password change failed', code: 'INTERNAL' });
  }
});

module.exports = router;
