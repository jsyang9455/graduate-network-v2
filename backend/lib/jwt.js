const jwt = require('jsonwebtoken');
const { canonicalRole } = require('./roles');
const { decrypt } = require('./pii');

function signUserToken(user) {
  const role = canonicalRole(user);
  return jwt.sign(
    {
      id: user.id,
      email: decrypt(user.email),
      name: user.name,
      user_type: user.user_type,
      role,
      school_id: user.school_id ?? null,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || '7d' }
  );
}

function publicUser(user) {
  if (!user) return null;
  const {
    password_hash,
    email_lookup,
    ...rest
  } = user;
  return {
    ...rest,
    email: rest.email != null ? decrypt(rest.email) : rest.email,
    phone: rest.phone != null ? decrypt(rest.phone) : rest.phone,
    role: canonicalRole(user),
    school_id: user.school_id ?? null,
  };
}

module.exports = { signUserToken, publicUser };
