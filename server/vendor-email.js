module.exports = function vendorEmailFilter(email) {
  const escapedEmail = email.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { email: new RegExp(`^${escapedEmail}$`, 'i') };
};
