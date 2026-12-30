const jwt = require('jsonwebtoken');
const { canonicalRole, isSystemAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const { query } = require('../config/database');

function attachUserFromToken(decoded) {
  return {
    ...decoded,
    role: decoded.role || canonicalRole(decoded),
    school_id: decoded.school_id ?? null,
  };
}

/** Use the current DB school and role. A token issued before school assignment must not hide same-school data. */
async function hydrateUser(decoded) {
  const result = await query(
    `SELECT id, email, name, user_type, school_id, school_name, is_active,
            COALESCE(is_counselor, false) AS is_counselor
     FROM users WHERE id = $1`,
    [decoded.id]
  );
  const row = result.rows[0];
  if (!row || row.is_active === false) return null;
  return {
    ...attachUserFromToken(decoded),
    id: row.id,
    email: row.email,
    name: row.name,
    user_type: row.user_type,
    school_id: row.school_id ?? null,
    school_name: row.school_name || null,
    is_counselor: row.is_counselor === true,
    role: canonicalRole(row),
  };
}

const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Authentication required');
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await hydrateUser(decoded);
    if (!user) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid token');
    }
    req.user = user;
    next();
  } catch (error) {
    if (error && (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' || error.name === 'NotBeforeError')) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid token');
    }
    console.error('auth hydrate error:', error.message);
    return sendError(res, 500, 'INTERNAL', 'Authentication failed');
  }
};

const optionalAuth = async (req, res, next) => {
  const header = req.header('Authorization');
  const token = header ? header.replace('Bearer ', '') : '';
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await hydrateUser(decoded);
    if (!user) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid token');
    }
    req.user = user;
    return next();
  } catch (error) {
    if (error && (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' || error.name === 'NotBeforeError')) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid token');
    }
    console.error('optional auth hydrate error:', error.message);
    return sendError(res, 500, 'INTERNAL', 'Authentication failed');
  }
};

const checkRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Authentication required');
    }

    const userRole = canonicalRole(req.user);
    const expanded = new Set();
    for (const role of roles) {
      if (role === 'admin' || role === 'system_admin') {
        expanded.add('admin');
        expanded.add('system_admin');
      } else {
        expanded.add(role);
      }
    }

    if (expanded.has(userRole) || expanded.has(req.user.user_type)) {
      return next();
    }

    return sendError(res, 403, 'FORBIDDEN', 'Access denied');
  };
};

module.exports = { auth, optionalAuth, checkRole, isSystemAdmin };
