'use strict';

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePagination(query = {}, options = {}) {
  const defaultLimit = positiveInteger(options.defaultLimit, 15);
  const maxLimit = positiveInteger(options.maxLimit, 50);
  const page = positiveInteger(query.page, 1);
  const limit = Math.min(positiveInteger(query.limit, defaultLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

function pagination(total, page, limit) {
  const totalPages = total ? Math.ceil(total / limit) : 0;
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1 && totalPages > 0
  };
}

function paginatedResponse(records, total, paging) {
  return { records, pagination: pagination(total, paging.page, paging.limit) };
}

function parseSort(query = {}, allowed = {}, defaultSort = '_id', stableField = '_id') {
  let requested = query.sort || query.sortBy || defaultSort;
  let direction = query.order || query.direction || 'asc';
  if (typeof requested === 'string' && /^[+-]/.test(requested)) {
    direction = requested[0] === '-' ? 'desc' : 'asc';
    requested = requested.slice(1);
  }
  if (typeof requested === 'string' && requested.includes(':')) {
    [requested, direction] = requested.split(':', 2);
  }
  const field = Object.prototype.hasOwnProperty.call(allowed, requested)
    ? allowed[requested]
    : allowed[defaultSort] || defaultSort;
  const order = String(direction).toLowerCase() === 'desc' ? -1 : 1;
  const sort = { [field]: order };
  if (field !== stableField) sort[stableField] = 1;
  return sort;
}

module.exports = { parsePagination, pagination, paginatedResponse, parseSort };
