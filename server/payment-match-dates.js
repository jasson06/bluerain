const MAX_MATCH_DAYS = 20;

function paymentDayDistance(left, right) {
  const utcDay = value => value ? Math.floor(new Date(value).getTime() / 86400000) : NaN;
  return Math.abs(utcDay(left) - utcDay(right));
}

module.exports = {MAX_MATCH_DAYS, paymentDayDistance};
