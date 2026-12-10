'use strict';

module.exports = function paymentDayEnd(now, timeZone) {
  if (!timeZone) {
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'short' });
  const today = formatter.format(now);
  let lower = now.getTime();
  let upper = lower + 2 * 86400000;
  while (upper - lower > 1) {
    const middle = Math.floor((upper + lower) / 2);
    if (formatter.format(middle) === today) lower = middle;
    else upper = middle;
  }
  return new Date(lower);
};