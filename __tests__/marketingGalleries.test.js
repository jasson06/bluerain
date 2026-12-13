const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { File } = require('buffer');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const os = require('os');
const sharp = require('sharp');
const register = require('../server/marketing-galleries');
const migration = require('../server/migrate-marketing-galleries');
const { readListings, template, suggestMappings, main: migrationMain } = require('../server/migrate-marketing-galleries');

const projectId = '680ee4eaf3b3192a3eb639a2';
const unitId = '680ee4eaf3b3192a3eb639a3';
const photoId = '680ee4eaf3b3192a3eb639a4';
const query = value => ({ lean: async () => value, select() { return this; }, sort() { return this; } });

function setup(uploadDir = '/unused') {
  const galleries = [{
    listingId: 'listing', projectId, unitId: null, unitLabel: '', revision: 1,
    photos: [{ _id: photoId, url: '/uploads/marketing/a.webp', thumbnail: '/uploads/marketing/a-thumb.webp' }]
  }];
  const Gallery = {
    find: jest.fn(filter => query(filter.projectId ? galleries.filter(g => g.projectId === filter.projectId) : galleries)),
    findOne: jest.fn(filter => query(galleries.find(g => g.listingId === filter.listingId && g.projectId === filter.projectId && String(g.unitId) === String(filter.unitId)) || null)),
    findOneAndUpdate: jest.fn((filter, update) => {
      const gallery = galleries.find(g => g.listingId === filter.listingId && g.projectId === filter.projectId &&
        String(g.unitId) === String(filter.unitId) &&
        (filter.revision === undefined || g.revision === filter.revision) &&
        (!filter['photos._id'] || g.photos.some(p => String(p._id) === filter['photos._id'])));
      if (!gallery) return query(null);
      if (update.$pull) gallery.photos = gallery.photos.filter(p => String(p._id) !== update.$pull.photos._id);
      if (update.$set) gallery.photos = update.$set.photos;
      if (update.$push) gallery.photos.push({ _id: new mongoose.Types.ObjectId(), ...update.$push.photos });
      gallery.revision += update.$inc.revision;
      return query(gallery);
    })
  };
  const m = new mongoose.Mongoose();
  m.models.MarketingGallery = Gallery;
  const app = express();
  app.use(express.json());
  register({
    app, mongoose: m, Project: { exists: async () => true },
    Unit: { findOne: () => query(null) }, uploadDir,
    authenticateManagerProfile: (req, res, next) => req.get('Authorization') === 'Bearer manager' ? next() : res.sendStatus(401)
  });
  return { app, galleries, Gallery };
}

test('public endpoint returns only the photo fields needed by the website', async () => {
  const { app } = setup();
  const result = await request(app).get('/api/public/marketing-galleries');
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ galleries: [{ listingId: 'listing', unitLabel: null, photos: [{ url: '/uploads/marketing/a.webp', thumbnail: '/uploads/marketing/a-thumb.webp' }] }] });
  expect(result.headers['cache-control']).toBe('no-store');
});

test('portfolio covers are batched, authenticated, and use the first listing with website fallbacks', async () => {
  const galleries = [
    { _id: '2', listingId: 'other', projectId, unitId: null, photos: [{ url: '/uploads/later.webp', thumbnail: '/uploads/later-thumb.webp' }] },
    { _id: '1', listingId: '110-webb', projectId, unitId: null, photos: [{ url: '/images/legacy.jpg', thumbnail: '/images/legacy.jpg' }] },
    { _id: '3', listingId: 'other', projectId: unitId, unitId: null, photos: [{ url: '/uploads/cover.webp', thumbnail: '/uploads/cover-thumb.webp' }] },
    { _id: '4', listingId: 'other', projectId: photoId, unitId: unitId, photos: [{ url: '/uploads/unit.webp', thumbnail: '/uploads/unit-thumb.webp' }] }
  ];
  const Gallery = {
    find: jest.fn(filter => {
      const selected = galleries.filter(g => filter.projectId.$in.includes(String(g.projectId)) && !g.unitId);
      return { select() { return this; }, sort: jest.fn(() => query(selected.sort((a, b) => a._id.localeCompare(b._id)))) };
    })
  };
  const m = new mongoose.Mongoose();
  m.models.MarketingGallery = Gallery;
  const app = express();
  register({ app, mongoose: m, Project: {}, Unit: {}, uploadDir: '/unused',
    authenticateManagerProfile: (req, res, next) => req.get('Authorization') === 'Bearer manager' ? next() : res.sendStatus(401) });
  const url = '/api/marketing-galleries/property-covers';
  expect((await request(app).get(url).query({ projectIds: projectId })).status).toBe(401);
  expect((await request(app).get(url).set('Authorization', 'Bearer manager').query({ projectIds: 'invalid' })).status).toBe(400);
  expect((await request(app).get(url).set('Authorization', 'Bearer manager')
    .query({ projectIds: Array(51).fill(projectId).join(',') })).status).toBe(400);
  const response = await request(app).get(url).set('Authorization', 'Bearer manager')
    .query({ projectIds: [projectId, unitId, photoId, projectId].join(',') });
  expect(response.status).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body.covers).toEqual([
    { projectId, thumbnail: '/images/image51.jpg' },
    { projectId: unitId, thumbnail: '/uploads/cover-thumb.webp' },
    { projectId: photoId, thumbnail: null }
  ]);
  expect(Gallery.find).toHaveBeenCalledTimes(1);
});

test('manager authorization and property ownership are required to remove photos', async () => {
  const { app, galleries } = setup();
  const url = `/api/marketing-galleries/${projectId}/listing/photos/${photoId}`;
  expect((await request(app).delete(url)).status).toBe(401);
  expect((await request(app).delete(`/api/marketing-galleries/${unitId}/listing/photos/${photoId}`).set('Authorization', 'Bearer manager')).status).toBe(404);
  expect(galleries[0].photos).toHaveLength(1);
  expect((await request(app).delete(url).set('Authorization', 'Bearer manager')).status).toBe(200);
  expect(galleries[0].photos).toHaveLength(0);
  expect((await request(app).get('/api/public/marketing-galleries')).body.galleries[0].photos).toEqual([]);
});

test('stale photo ordering is rejected instead of overwriting another edit', async () => {
  const { app, galleries } = setup();
  const url = `/api/marketing-galleries/${projectId}/listing/photos`;
  const result = await request(app).put(url).set('Authorization', 'Bearer manager').send({ photoIds: [photoId], revision: 0 });
  expect(result.status).toBe(409);
  expect(galleries[0].photos).toHaveLength(1);
});

test('legacy site photos stay read-only and uploaded photos can still be reordered', async () => {
  const { app, galleries } = setup();
  const legacyId = '680ee4eaf3b3192a3eb639a5';
  const secondId = '680ee4eaf3b3192a3eb639a6';
  galleries[0].listingId = '110-webb';
  galleries[0].photos.unshift({ _id: legacyId, url: '/images/image51.jpg', thumbnail: '/uploads/marketing/imported/old.webp' });
  galleries[0].photos.push({ _id: secondId, url: '/uploads/marketing/b.webp', thumbnail: '/uploads/marketing/b-thumb.webp' });
  const manager = await request(app).get(`/api/marketing-galleries/${projectId}`).set('Authorization', 'Bearer manager');
  expect(manager.body.galleries[0].photos.map(photo => photo._id)).toEqual([photoId, secondId]);
  expect(manager.body.galleries[0].fallbackPhotos[0].url).toBe('/images/image51.jpg');
  const publicGallery = await request(app).get('/api/public/marketing-galleries');
  expect(publicGallery.body.galleries[0].photos.map(photo => photo.url)).toEqual(['/uploads/marketing/a.webp', '/uploads/marketing/b.webp']);
  const url = `/api/marketing-galleries/${projectId}/110-webb/photos`;
  const reordered = await request(app).put(url).set('Authorization', 'Bearer manager').send({ photoIds: [secondId, photoId], revision: 1 });
  expect(reordered.status).toBe(200);
  expect(reordered.body.gallery.photos.map(photo => photo._id)).toEqual([secondId, photoId]);
  expect(galleries[0].photos.map(photo => String(photo._id))).toEqual([legacyId, secondId, photoId]);
  const deleted = await request(app).delete(`${url}/${legacyId}`).set('Authorization', 'Bearer manager');
  expect(deleted.status).toBe(403);
  expect(galleries[0].photos.map(photo => String(photo._id))).toEqual([legacyId, secondId, photoId]);
});

test('manager receives original property and unit photos as fallback without importing them', async () => {
  const { app, galleries } = setup();
  galleries[0].listingId = '110-webb';
  galleries[0].photos = [];
  galleries.push({ listingId: '110-webb', projectId, unitId, unitLabel: '101', revision: 0, photos: [] });
  const response = await request(app).get(`/api/marketing-galleries/${projectId}`).set('Authorization', 'Bearer manager');
  expect(response.status).toBe(200);
  expect(response.body.galleries[0].photos).toEqual([]);
  expect(response.body.galleries[0].fallbackPhotos[0].url).toBe('/images/image51.jpg');
  expect(response.body.galleries[1].photos).toEqual([]);
  expect(response.body.galleries[1].fallbackPhotos[0].url).toBe('/images/image63.jpg');
});

test('uploads validate image content and generate a smaller thumbnail', async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'marketing-gallery-'));
  try {
    const { app, galleries } = setup(dir);
    const url = `/api/marketing-galleries/${projectId}/listing/photos`;
    const invalid = await request(app).post(url).set('Authorization', 'Bearer manager').attach('photo', Buffer.from('not an image'), 'fake.jpg');
    expect(invalid.status).toBe(422);
    expect(galleries[0].photos).toHaveLength(1);
    const wrongUnit = await request(app).post(`${url}?unitId=${unitId}`).set('Authorization', 'Bearer manager').attach('photo', Buffer.from('no'), 'fake.jpg');
    expect(wrongUnit.status).toBe(404);
    const oversized = await request(app).post(url).set('Authorization', 'Bearer manager').attach('photo', Buffer.alloc(20 * 1024 * 1024 + 1), 'large.jpg');
    expect(oversized.status).toBe(413);
    const image = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#8499aa' } }).jpeg().toBuffer();
    const uploaded = await request(app).post(url).set('Authorization', 'Bearer manager').attach('photo', image, 'photo.jpg');
    expect(uploaded.status).toBe(201);
    const photo = uploaded.body.gallery.photos[1];
    expect(photo.url).toMatch(/^\/uploads\/marketing\/.*\.webp$/);
    const thumb = await fs.promises.readFile(path.join(dir, photo.thumbnail.slice('/uploads/'.length)));
    expect((await sharp(thumb).metadata()).width).toBe(320);
    const deleted = await request(app).delete(`${url}/${photo._id}`).set('Authorization', 'Bearer manager');
    expect(deleted.status).toBe(200);
    expect(await fs.promises.stat(path.join(dir, photo.url.slice('/uploads/'.length)))).toBeDefined();
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('migration template includes every existing listing and its unit labels', () => {
  const listings = readListings();
  const mapping = template(listings);
  expect(Object.keys(mapping)).toHaveLength(listings.multifamily.length + listings.singlefamily.length);
  expect(Object.keys(mapping['110-webb'].units)).toEqual(listings.multifamily.find(p => p.id === '110-webb').units);
  expect(mapping['8030-bluewater'].units).toEqual({ home: '' });
});

test('address suggestions map unique properties and exact unit numbers', () => {
  const listings = { multifamily: [{ id: 'webb', name: 'Webb', address: '110 Webb St, San Antonio, TX 78223', units: ['101', '102'] }], singlefamily: [] };
  const projects = [{ _id: projectId, type: 'Multifamily', address: { addressLine1: '110 WEBB STREET', city: 'San Antonio', state: 'TX', zip: '78223-1234' } }];
  const units = [{ _id: unitId, projectId, number: '101' }];
  const result = suggestMappings(listings, projects, units);
  expect(result.mapping.webb.projectId).toBe(projectId);
  expect(result.mapping.webb.units).toEqual({ '101': unitId, '102': '' });
  expect(result.warnings).toEqual([expect.stringContaining('webb/102')]);
});

test('ambiguous and mismatched addresses or units require manual mapping', () => {
  const listings = { multifamily: [{ id: 'webb', name: 'Webb', address: '110 Webb St, San Antonio, TX 78223', units: ['101'] }], singlefamily: [] };
  const address = { addressLine1: '110 Webb Street', city: 'San Antonio', state: 'TX', zip: '78223' };
  const project = { _id: projectId, type: 'Multifamily', address };
  const units = [{ _id: unitId, projectId, number: '101' }, { _id: photoId, projectId, number: '101' }];
  const ambiguousProject = suggestMappings(listings, [project, { ...project, _id: photoId }], units);
  expect(ambiguousProject.mapping.webb.projectId).toBe('');
  expect(ambiguousProject.warnings[0]).toContain('multiple projects');
  const ambiguousUnit = suggestMappings(listings, [project], units);
  expect(ambiguousUnit.mapping.webb.units['101']).toBe('');
  expect(ambiguousUnit.warnings[0]).toContain('ambiguous');
  for (const candidate of [
    { ...project, address: { ...address, zip: '78201' } },
    { ...project, address: { ...address, addressLine2: 'Suite 2' } },
    { ...project, address: { ...address, city: 'Another City' } }
  ]) {
    expect(suggestMappings(listings, [candidate], units).mapping.webb.projectId).toBe('');
  }
});

test('single-family homes are suggested only when the property has exactly one unit', () => {
  const listings = { multifamily: [], singlefamily: [{ id: 'home', name: 'Home', address: '8030 Bluewater Cove, San Antonio, TX 78254' }] };
  const project = { _id: projectId, type: 'Single-family', address: { addressLine1: '8030 Bluewater Cove', city: 'San Antonio', state: 'TX' } };
  const unit = { _id: unitId, projectId, number: '1' };
  expect(suggestMappings(listings, [project], [unit]).mapping.home.units.home).toBe(unitId);
  const ambiguous = suggestMappings(listings, [project], [unit, { ...unit, _id: photoId }]);
  expect(ambiguous.mapping.home.units.home).toBe('');
  expect(ambiguous.warnings[0]).toContain('ambiguous');
});

test('suggest command reads the database and emits a mapping without writing to it', async () => {
  const project = { _id: projectId, type: 'Multifamily', address: { addressLine1: '110 Webb Street', city: 'San Antonio', state: 'TX', zip: '78223' } };
  const collections = {
    projects: { find: jest.fn(() => ({ toArray: async () => [project] })) },
    units: { find: jest.fn(() => ({ toArray: async () => [{ _id: unitId, projectId, number: '101' }] })) }
  };
  const previousArgv = process.argv;
  const previousUri = process.env.MONGO_URI;
  process.argv = ['node', 'migration', '--suggest'];
  process.env.MONGO_URI = 'mongodb://test.invalid/test';
  const connect = jest.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
  const collection = jest.spyOn(mongoose.connection, 'collection').mockImplementation(name => collections[name]);
  const dotenv = jest.spyOn(require('dotenv'), 'config').mockReturnValue({});
  const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const warnings = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await migrationMain();
    const mapping = JSON.parse(output.mock.calls[0][0]);
    expect(mapping['110-webb'].projectId).toBe(projectId);
    expect(mapping['110-webb'].units['101']).toBe(unitId);
    expect(mapping['110-webb'].units['102']).toBe('');
    expect(connect).toHaveBeenCalledWith(process.env.MONGO_URI, { autoIndex: false });
    expect(collections.projects.find).toHaveBeenCalledTimes(1);
    expect(collections.units.find).toHaveBeenCalledTimes(1);
  } finally {
    process.argv = previousArgv;
    if (previousUri === undefined) delete process.env.MONGO_URI; else process.env.MONGO_URI = previousUri;
    connect.mockRestore(); collection.mockRestore(); dotenv.mockRestore(); output.mockRestore(); warnings.mockRestore();
  }
});

test('check-ready validates complete listings and reports incomplete mappings without writing', async () => {
  const listings = readListings();
  const mapping = template(listings);
  mapping['110-webb'].projectId = projectId;
  const numbers = ['101', '102', '201', '202'];
  const ids = numbers.map((_, index) => `680ee4eaf3b3192a3eb639${String(index + 10)}`);
  numbers.forEach((number, index) => { mapping['110-webb'].units[number] = ids[index]; });
  let contents = JSON.stringify(mapping);
  const originalRead = fs.readFileSync;
  const read = jest.spyOn(fs, 'readFileSync').mockImplementation((filename, ...args) =>
    filename === '/virtual/mapping.json' ? contents : originalRead.call(fs, filename, ...args));
  const previousArgv = process.argv;
  const previousUri = process.env.MONGO_URI;
  process.argv = ['node', 'migration', '--check-ready', '/virtual/mapping.json'];
  process.env.MONGO_URI = 'mongodb://test.invalid/test';
  const Gallery = { findOne: jest.fn(() => query(null)), updateOne: jest.fn() };
  const previousModel = mongoose.models.MarketingGallery;
  mongoose.models.MarketingGallery = Gallery;
  const collections = {
    projects: { findOne: jest.fn(async () => ({ _id: projectId, name: 'Webb', address: { addressLine1: '110 Webb St', city: 'San Antonio', state: 'TX', zip: '78223' } })) },
    units: { findOne: jest.fn(async filter => ({ _id: filter._id, number: numbers[ids.indexOf(String(filter._id))] })) }
  };
  const connect = jest.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
  const collection = jest.spyOn(mongoose.connection, 'collection').mockImplementation(name => collections[name]);
  const dotenv = jest.spyOn(require('dotenv'), 'config').mockReturnValue({});
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await migrationMain();
    expect(collections.projects.findOne).toHaveBeenCalledTimes(1);
    expect(collections.units.findOne).toHaveBeenCalledTimes(4);
    expect(Gallery.updateOne).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('401-kendall'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Validated 5 galleries'));
    mapping['401-kendall'].units['101'] = 'invalid';
    contents = JSON.stringify(mapping);
    await expect(migrationMain()).rejects.toThrow('401-kendall: mapping contains an invalid ID');
  } finally {
    process.argv = previousArgv;
    if (previousUri === undefined) delete process.env.MONGO_URI; else process.env.MONGO_URI = previousUri;
    if (previousModel === undefined) delete mongoose.models.MarketingGallery; else mongoose.models.MarketingGallery = previousModel;
    read.mockRestore(); connect.mockRestore(); collection.mockRestore(); dotenv.mockRestore(); log.mockRestore(); warn.mockRestore();
  }
});

function mappingApi(existing = [], extraUnits = []) {
  const project = { _id: projectId, name: 'Webb', type: 'Multifamily', address: { addressLine1: '110 Webb Street', city: 'San Antonio', state: 'TX', zip: '78223' } };
  const units = [{ _id: unitId, projectId, number: '101' }, ...extraUnits];
  const Gallery = {
    find: jest.fn(filter => query(filter.listingId ? existing.filter(g => g.listingId === filter.listingId) : existing)),
    findOne: jest.fn(filter => query(existing.find(g => g.listingId === filter.listingId && g.projectId === filter.projectId && String(g.unitId) === String(filter.unitId)) || null))
  };
  const m = new mongoose.Mongoose();
  m.models.MarketingGallery = Gallery;
  const app = express(); app.use(express.json());
  register({
    app, mongoose: m, uploadDir: '/unused',
    Project: { exists: async id => id._id === projectId, findById: () => query(project), find: () => query([project]) },
    Unit: { find: () => query(units), findOne: filter => query(units.find(unit => unit._id === filter._id && unit.projectId === filter.projectId) || null) },
    authenticateManagerProfile: (req, res, next) => req.get('Authorization') === 'Bearer manager' ? next() : res.sendStatus(401)
  });
  return { app, Gallery };
}

test('mapping options require a manager and expose address suggestions and unit matches', async () => {
  const { app } = mappingApi();
  const url = `/api/marketing-galleries/${projectId}/mapping-options`;
  expect((await request(app).get(url)).status).toBe(401);
  const result = await request(app).get(url).set('Authorization', 'Bearer manager');
  expect(result.status).toBe(200);
  expect(result.body.listings.find(listing => listing.id === '110-webb')).toMatchObject({
    suggested: true, unavailable: false, suggestedUnits: { '101': unitId, '102': '' }
  });
});

test('mapping saves the selected listing and reviewed units without importing photos', async () => {
  const { app } = mappingApi();
  const importer = jest.spyOn(migration, 'saveGalleryMappings').mockResolvedValue();
  try {
    const url = `/api/marketing-galleries/${projectId}/mapping`;
    expect((await request(app).post(url).send({ listingId: '110-webb', units: { '101': unitId } })).status).toBe(401);
    const response = await request(app).post(url).set('Authorization', 'Bearer manager').send({ listingId: '110-webb', units: { '101': unitId, '102': '' } });
    expect(response.status).toBe(200);
    expect(importer).toHaveBeenCalledWith(expect.objectContaining({
      galleries: [
        expect.objectContaining({ listingId: '110-webb', projectId, unitId: null, unitLabel: '', photos: [] }),
        expect.objectContaining({ listingId: '110-webb', projectId, unitId, unitLabel: '101', photos: [] })
      ]
    }));
    const badUnit = await request(app).post(url).set('Authorization', 'Bearer manager').send({ listingId: '110-webb', units: { '101': photoId } });
    expect(badUnit.status).toBe(400);
    const duplicate = await request(app).post(url).set('Authorization', 'Bearer manager').send({ listingId: '110-webb', units: { '101': unitId, '102': unitId } });
    expect(duplicate.status).toBe(400);
    expect(importer).toHaveBeenCalledTimes(1);
  } finally { importer.mockRestore(); }
});

test('mapping refuses to replace another property or unit association', async () => {
  const importer = jest.spyOn(migration, 'saveGalleryMappings').mockResolvedValue();
  try {
    const { app } = mappingApi([{ listingId: '110-webb', projectId: photoId, unitId: null, unitLabel: '' }]);
    const response = await request(app).post(`/api/marketing-galleries/${projectId}/mapping`)
      .set('Authorization', 'Bearer manager').send({ listingId: '110-webb', units: {} });
    expect(response.status).toBe(409);
    expect(importer).not.toHaveBeenCalled();
    const options = await request(app).get(`/api/marketing-galleries/${projectId}/mapping-options`).set('Authorization', 'Bearer manager');
    expect(options.body.listings.find(listing => listing.id === '110-webb').unavailable).toBe(true);
    const linked = mappingApi([
      { listingId: '110-webb', projectId, unitId: null, unitLabel: '' },
      { listingId: '110-webb', projectId, unitId, unitLabel: '101' }
    ], [{ _id: photoId, projectId, number: '102' }]);
    const remap = await request(linked.app).post(`/api/marketing-galleries/${projectId}/mapping`)
      .set('Authorization', 'Bearer manager').send({ listingId: '110-webb', units: { '101': photoId } });
    expect(remap.status).toBe(409);
    const linkedOptions = await request(linked.app).get(`/api/marketing-galleries/${projectId}/mapping-options`).set('Authorization', 'Bearer manager');
    expect(linkedOptions.body.listings.find(listing => listing.id === '110-webb')).toMatchObject({ linked: true, existingUnits: { '101': unitId } });
  } finally { importer.mockRestore(); }
});

test('photo upload refuses to guess an unmapped unit label', async () => {
  const { app } = mappingApi([{ listingId: '110-webb', projectId, unitId: null, unitLabel: '' }]);
  const response = await request(app).post(`/api/marketing-galleries/${projectId}/110-webb/photos?unitId=${unitId}`)
    .set('Authorization', 'Bearer manager').attach('photo', Buffer.from('unused'), 'photo.jpg');
  expect(response.status).toBe(409);
  expect(response.body.message).toMatch(/link this unit/i);
});

test('saving mappings preserves existing galleries without writing image files', async () => {
  const write = jest.spyOn(fs.promises, 'writeFile');
  const mkdir = jest.spyOn(fs.promises, 'mkdir');
  try {
    const Gallery = { createIndexes: jest.fn(), updateOne: jest.fn() };
    const galleries = [{ listingId: '110-webb', projectId, unitId: null, unitLabel: '', photos: [] }];
    await migration.saveGalleryMappings({ Gallery, galleries });
    expect(Gallery.updateOne).toHaveBeenCalledWith(
      { listingId: '110-webb', projectId, unitId: null, unitLabel: '' },
      { $setOnInsert: galleries[0] }, { upsert: true }
    );
    expect(write).not.toHaveBeenCalled();
    expect(mkdir).not.toHaveBeenCalled();
  } finally { write.mockRestore(); mkdir.mockRestore(); }
});

function galleryUi(initialGalleries, suggested = true, settings = {}) {
  function node(tag) {
    const listeners = {};
    let html = '';
    let text = '';
    return {
      tag, children: [], dataset: {}, style: {}, attributes: {}, classList: { add() {}, remove() {} }, isConnected: true, value: '', disabled: false,
      set innerHTML(value) { html = value; this.children = []; },
      get innerHTML() { return html; },
      set textContent(value) { text = value; this.children = []; },
      get textContent() { return text; },
      appendChild(child) {
        if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(item => item !== child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      append(...children) { children.forEach(child => this.appendChild(child)); },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(type, handler) { (listeners[type] ||= []).push(handler); },
      async dispatch(type, event = {}) { for (const handler of listeners[type] || []) await handler({ preventDefault() {}, ...event }); },
      focus: jest.fn(),
      click: jest.fn(),
      setPointerCapture: jest.fn(),
      showModal() { this.open = true; },
      close() { this.open = false; return this.dispatch('close'); },
      remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(item => item !== this);
        this.isConnected = false;
      },
      querySelectorAll(selector) {
        const tags = selector.split(',').map(item => item.trim());
        return descendants(this).filter(child => tags.some(tag => tag.startsWith('.')
          ? (child.className || '').split(' ').includes(tag.slice(1))
          : child.tag === tag));
      }
    };
  }
  function descendants(root) { return root.children.flatMap(child => [child, ...descendants(child)]); }
  const root = node('div');
  const body = node('body');
  let galleries = initialGalleries;
  const requests = [];
  const context = {
    document: { createElement: node, getElementById: () => null, body },
    FormData, console, window: { confirm: () => true }, showNotification: jest.fn(),
    managerSessionRequest: jest.fn(async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith('/mapping-options')) return { ok: true, json: async () => ({
        property: { name: 'Webb', address: { addressLine1: '110 Webb St' } },
        units: [{ id: unitId, number: '101' }],
        listings: [{ id: '110-webb', name: 'Webb', address: '110 Webb St', labels: ['101'], suggested, suggestedUnits: { '101': unitId }, linked: false, unavailable: false, existingUnits: {} }]
      }) };
      if (url.endsWith('/mapping')) {
        galleries = [{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }, { listingId: '110-webb', unitId, photos: [], revision: 0 }];
        return { ok: true, json: async () => ({ message: 'Linked' }) };
      }
      if (options.method === 'DELETE') {
        return { ok: true, json: async () => ({ gallery: { listingId: '110-webb', unitId: null, photos: [], revision: 2 } }) };
      }
      if (options.method === 'POST') {
        const count = requests.filter(item => item.options.method === 'POST').length;
        if (settings.failAt === count) return { ok: false, json: async () => ({ message: 'Invalid photo' }) };
        const selected = galleries.find(gallery => url.includes(`/${encodeURIComponent(gallery.listingId)}/photos`) &&
          (url.includes(`unitId=${unitId}`) ? gallery.unitId === unitId : !gallery.unitId));
        const updated = { ...selected, revision: selected.revision + 1, photos: [...selected.photos, {
          _id: `upload-${count}`, url: `/uploads/${count}.webp`, thumbnail: `/uploads/${count}-thumb.webp`
        }] };
        galleries = galleries.map(gallery => gallery === selected ? updated : gallery);
        return { ok: true, json: async () => ({ gallery: updated }) };
      }
      if (options.method === 'PUT') {
        const selected = galleries.find(gallery => url.includes(`unitId=${unitId}`) ? gallery.unitId === unitId : !gallery.unitId);
        const ids = JSON.parse(options.body).photoIds;
        const updated = { ...selected, revision: selected.revision + 1, photos: ids.map(id => selected.photos.find(photo => String(photo._id) === id)) };
        galleries = galleries.map(gallery => gallery === selected ? updated : gallery);
        return { ok: true, json: async () => ({ gallery: updated }) };
      }
      return { ok: true, json: async () => ({ galleries }) };
    })
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/marketing-gallery.js'), 'utf8'), context);
  return { root, body, context, requests, descendants: () => descendants(root), bodyDescendants: () => descendants(body) };
}

function unitCardsUi(galleries, unitIds) {
  const ui = galleryUi(galleries);
  const grid = ui.context.document.createElement('div');
  const cards = unitIds.map(id => {
    const card = ui.context.document.createElement('div');
    card.className = 'unit-card-photos';
    card.dataset.unitId = id;
    card.textContent = 'Loading photos…';
    grid.appendChild(card);
    return card;
  });
  ui.context.document.getElementById = id => id === 'unitsGrid' ? grid : null;
  ui.context.state = { currentProperty: { _id: projectId }, currentTab: 'units', portfolioMode: false };
  return { ...ui, grid, cards };
}

test('unit cards load compact previews in one request and open the remaining photos', async () => {
  const otherUnit = '680ee4eaf3b3192a3eb639a5';
  const missingUnit = '680ee4eaf3b3192a3eb639a6';
  const uploaded = Array.from({ length: 4 }, (_, index) => ({
    url: `/uploads/full-${index}.webp`, thumbnail: `/uploads/thumb-${index}.webp`
  }));
  const ui = unitCardsUi([
    { listingId: '110-webb', unitId: null, photos: [] },
    { listingId: '110-webb', unitId, photos: [], fallbackPhotos: [{ url: '/images/existing.jpg', thumbnail: '/images/existing.jpg' }] },
    { listingId: '110-webb', unitId: otherUnit, photos: uploaded }
  ], [unitId, otherUnit, missingUnit]);
  await ui.context.loadUnitCardPhotos(projectId);
  expect(ui.requests).toHaveLength(1);
  const fallback = ui.cards[0].querySelectorAll('img')[0];
  expect(fallback.src).toBe('/images/existing.jpg');
  expect(fallback.loading).toBe('lazy');
  expect(ui.cards[1].querySelectorAll('img').map(image => image.src)).toEqual([
    '/uploads/thumb-0.webp', '/uploads/thumb-1.webp', '/uploads/thumb-2.webp'
  ]);
  expect(ui.cards[2].textContent).toBe('No unit photos');
  const more = ui.cards[1].querySelectorAll('button').find(button => button.textContent === '+1');
  await more.dispatch('click');
  expect(ui.bodyDescendants().find(item => item.tag === 'img').src).toBe('/uploads/full-3.webp');
});

test('unit photo errors show a retry action and stale responses do not update another property', async () => {
  const ui = unitCardsUi([{ listingId: '110-webb', unitId: null, photos: [] }], [unitId]);
  const original = ui.context.managerSessionRequest.getMockImplementation();
  ui.context.managerSessionRequest.mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Unavailable' }) });
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await ui.context.loadUnitCardPhotos(projectId);
    expect(ui.cards[0].textContent).toBe('Photos unavailable. ');
    await ui.cards[0].querySelectorAll('button')[0].dispatch('click');
    expect(ui.cards[0].textContent).toBe('No unit photos');
    let finish;
    ui.context.managerSessionRequest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = ui.context.loadUnitCardPhotos(projectId);
    ui.context.state.currentProperty = { _id: 'another-property' };
    finish({ ok: true, json: async () => ({ galleries: [] }) });
    await pending;
    expect(ui.cards[0].textContent).toBe('No unit photos');
    expect(ui.context.managerSessionRequest.getMockImplementation()).toBe(original);
  } finally { error.mockRestore(); }
});

test('a unit card refreshes after a photo is uploaded in unit details', async () => {
  const ui = unitCardsUi([
    { listingId: '110-webb', unitId: null, photos: [], revision: 0 },
    { listingId: '110-webb', unitId, photos: [], revision: 0, fallbackPhotos: [{ url: '/images/existing.jpg' }] }
  ], [unitId]);
  await ui.context.loadUnitCardPhotos(projectId);
  await ui.context.loadMarketingGallery(ui.root, projectId, unitId);
  const dropZone = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  await dropZone.dispatch('drop', { dataTransfer: { files: [new File(['image'], 'new.png', { type: 'image/png' })] } });
  await new Promise(resolve => setImmediate(resolve));
  expect(ui.cards[0].querySelectorAll('img')[0].src).toBe('/uploads/1-thumb.webp');
});

test('manager can open the mapping button and save suggested property and unit links', async () => {
  const ui = galleryUi([]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const mappingButton = ui.descendants().find(item => item.textContent === 'Map website listing');
  expect(ui.descendants().map(item => item.textContent)).toContain('Map website listing');
  await mappingButton.dispatch('click');
  const form = ui.descendants().find(item => item.tag === 'form');
  expect(form).toBeDefined();
  expect(ui.descendants().some(item => item.textContent.includes('(address match)'))).toBe(true);
  await form.dispatch('submit');
  const saved = ui.requests.find(request => request.url.endsWith('/mapping'));
  expect(JSON.parse(saved.options.body)).toEqual({ listingId: '110-webb', units: { '101': unitId } });
  expect(ui.descendants().some(item => item.textContent === 'Upload')).toBe(true);
});

test('unmapped units offer mapping instead of uploading into a guessed gallery', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }]);
  await ui.context.loadMarketingGallery(ui.root, projectId, unitId);
  expect(ui.descendants().some(item => item.textContent === 'Map website listing')).toBe(true);
  expect(ui.descendants().some(item => item.textContent === 'Upload')).toBe(false);
});

test.each([
  ['unlinked', []],
  ['linked', [{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }]]
])('the %s gallery places mapping beside its heading', async (_label, galleries) => {
  const ui = galleryUi(galleries);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const header = ui.descendants().find(item => item.className === 'marketing-gallery-header');
  expect(header.children.map(item => item.textContent)).toEqual(['Website photos', 'Map website listing']);
});

test('dropping multiple photos uploads them in order to the selected unit', async () => {
  const ui = galleryUi([
    { listingId: '110-webb', unitId: null, photos: [], revision: 0 },
    { listingId: '110-webb', unitId, photos: [], revision: 0 }
  ]);
  await ui.context.loadMarketingGallery(ui.root, projectId, unitId);
  const form = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  const input = ui.descendants().find(item => item.tag === 'input');
  expect(input.multiple).toBe(true);
  const files = ['first.png', 'second.png'].map(name => new File(['image'], name, { type: 'image/png' }));
  const preventDefault = jest.fn();
  await form.dispatch('drop', { dataTransfer: { files }, preventDefault });
  const uploads = ui.requests.filter(item => item.options.method === 'POST');
  expect(preventDefault).toHaveBeenCalled();
  expect(uploads.map(item => item.options.body.get('photo').name)).toEqual(['first.png', 'second.png']);
  expect(uploads.every(item => item.url.includes(`?unitId=${unitId}`))).toBe(true);
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-status').textContent).toBe('2 photos uploaded.');
  expect(ui.descendants().filter(item => item.className === 'marketing-gallery-tile')).toHaveLength(2);
});

test('partial upload failure reports confirmed photos and stops before uploading the rest', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }], true, { failAt: 2 });
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const form = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  const files = ['one.png', 'bad.png', 'three.png'].map(name => new File(['image'], name, { type: 'image/png' }));
  await form.dispatch('drop', { dataTransfer: { files } });
  const uploads = ui.requests.filter(item => item.options.method === 'POST');
  expect(uploads).toHaveLength(2);
  const status = ui.descendants().find(item => item.className === 'marketing-gallery-status');
  expect(status.textContent).toMatch(/1 of 3 photos confirmed.*bad\.png.*Invalid photo.*Reload photos before retrying/);
  expect(status.children.some(item => item.textContent === 'Reload photos')).toBe(true);
  expect(ui.descendants().filter(item => item.className === 'marketing-gallery-tile')).toHaveLength(1);
});

test('reloading after an upload error preserves the selected website listing', async () => {
  const ui = galleryUi([
    { listingId: '110-webb', unitId: null, photos: [], revision: 0 },
    { listingId: '410-regina', unitId: null, photos: [], revision: 0 }
  ], true, { failAt: 1 });
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const select = ui.descendants().find(item => item.tag === 'select');
  select.value = '410-regina';
  await select.dispatch('change');
  const form = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  await form.dispatch('drop', { dataTransfer: { files: [new File(['bad'], 'bad.png', { type: 'image/png' })] } });
  await ui.descendants().find(item => item.textContent === 'Reload photos').dispatch('click');
  expect(ui.descendants().find(item => item.tag === 'select').value).toBe('410-regina');
});

test('uploads ignore overlapping drops and stop when the gallery is replaced', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }]);
  const original = ui.context.managerSessionRequest.getMockImplementation();
  let release;
  ui.context.managerSessionRequest.mockImplementation(async (url, options) => {
    if (options.method === 'POST') await new Promise(resolve => { release = resolve; });
    return original(url, options);
  });
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const form = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  const files = ['one.png', 'two.png'].map(name => new File(['image'], name, { type: 'image/png' }));
  const pending = form.dispatch('drop', { dataTransfer: { files } });
  await form.dispatch('drop', { dataTransfer: { files } });
  ui.root.dataset.galleryRequest = '';
  release();
  await pending;
  expect(ui.requests.filter(item => item.options.method === 'POST')).toHaveLength(1);
});

test('one Upload button opens the picker and uploads selected photos immediately', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], revision: 0 }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const dropZone = ui.descendants().find(item => item.className === 'marketing-gallery-upload');
  await dropZone.dispatch('drop', { dataTransfer: { files: [] } });
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-status').textContent).toMatch(/Select or drop/);
  const input = ui.descendants().find(item => item.tag === 'input');
  const button = ui.descendants().find(item => item.textContent === 'Upload');
  expect(input.hidden).toBe(true);
  expect(dropZone.children.filter(item => item.tag === 'button')).toEqual([button]);
  await button.dispatch('click');
  expect(input.click).toHaveBeenCalledTimes(1);
  input.files = [];
  await input.dispatch('change');
  expect(ui.requests.some(item => item.options.method === 'POST')).toBe(false);
  input.files = [new File(['image'], 'chosen.png', { type: 'image/png' })];
  await input.dispatch('change');
  expect(ui.requests.find(item => item.options.method === 'POST').options.body.get('photo').name).toBe('chosen.png');
});

test('existing website photos are read-only and return after the last uploaded photo is removed', async () => {
  const ui = galleryUi([{
    listingId: '110-webb', unitId: null, revision: 1,
    fallbackPhotos: [{ url: '/images/image51.jpg', thumbnail: '/images/image51.jpg' }],
    photos: [{ _id: photoId, url: '/uploads/marketing/a.webp', thumbnail: '/uploads/marketing/a-thumb.webp' }]
  }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  expect(ui.descendants().find(item => item.tag === 'img').src).toBe('/uploads/marketing/a-thumb.webp');
  await ui.descendants().find(item => item.textContent === 'Remove').dispatch('click');
  expect(ui.descendants().find(item => item.tag === 'img').src).toBe('/images/image51.jpg');
  expect(ui.descendants().some(item => item.textContent === 'Remove')).toBe(false);
  expect(ui.context.showNotification).toHaveBeenLastCalledWith('Showing read-only website photos. Uploads replace them.', 'info', 5000);
});

test('empty galleries show a brief notification about website defaults', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], fallbackPhotos: [], revision: 0 }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  expect(ui.context.showNotification).toHaveBeenCalledWith('No uploaded photos. Website defaults show if available.', 'info', 5000);
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-status').textContent).toBe('');
});

test('gallery previews five photos and browses every original with buttons and arrow keys', async () => {
  const photos = Array.from({ length: 7 }, (_, index) => ({
    url: `/images/full-${index}.jpg`, thumbnail: `/images/thumb-${index}.jpg`
  }));
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], fallbackPhotos: photos }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const tiles = ui.descendants().filter(item => item.className === 'marketing-gallery-tile');
  expect(tiles).toHaveLength(5);
  expect(tiles[4].children[0].src).toBe('/images/thumb-4.jpg');
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-view-all').textContent).toBe('View all 7 photos');
  await tiles[4].dispatch('click');
  const viewer = ui.body.children[0];
  const nodes = ui.bodyDescendants();
  const image = nodes.find(item => item.tag === 'img');
  const next = nodes.find(item => item.attributes['aria-label'] === 'Next photo');
  const previous = nodes.find(item => item.attributes['aria-label'] === 'Previous photo');
  expect(image.src).toBe('/images/full-4.jpg');
  await next.dispatch('click');
  expect(image.src).toBe('/images/full-5.jpg');
  await viewer.dispatch('keydown', { key: 'ArrowRight' });
  expect(image.src).toBe('/images/full-6.jpg');
  expect(next.disabled).toBe(true);
  await image.dispatch('error');
  expect(nodes.find(item => item.className === 'marketing-photo-viewer-error').textContent).toMatch(/unable to load/i);
  await previous.dispatch('click');
  expect(image.src).toBe('/images/full-5.jpg');
  expect(nodes.find(item => item.className === 'marketing-photo-viewer-error').textContent).toBe('');
  await nodes.find(item => item.attributes['aria-label'] === 'Close photo viewer').dispatch('click');
  expect(viewer.isConnected).toBe(false);
  expect(tiles[4].focus).toHaveBeenCalled();
});

test('unit uploads remain manageable and cover changes keep the management panel open', async () => {
  const secondId = '507f1f77bcf86cd799439099';
  const ui = galleryUi([
    { listingId: '110-webb', unitId: null, photos: [], revision: 0 },
    { listingId: '110-webb', unitId, revision: 1, photos: [
      { _id: photoId, url: '/uploads/first.webp', thumbnail: '/uploads/first-thumb.webp' },
      { _id: secondId, url: '/uploads/second.webp', thumbnail: '/uploads/second-thumb.webp' }
    ] }
  ]);
  await ui.context.loadMarketingGallery(ui.root, projectId, unitId);
  await ui.descendants().find(item => item.textContent === 'Cover').dispatch('click');
  const request = ui.requests.find(item => item.options.method === 'PUT');
  expect(request.url).toContain(`?unitId=${unitId}`);
  expect(JSON.parse(request.options.body)).toEqual({ photoIds: [secondId, photoId], revision: 1 });
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-manage').open).toBe(true);
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-tile').children[0].src).toBe('/uploads/second-thumb.webp');
});

test('dragging a unit photo saves its new position and updates the cover', async () => {
  const photos = ['a', 'b', 'c'].map(id => ({ _id: id, url: `/uploads/${id}.webp` }));
  const ui = galleryUi([
    { listingId: '110-webb', unitId: null, photos: [], revision: 0 },
    { listingId: '110-webb', unitId, photos, revision: 4 }
  ]);
  await ui.context.loadMarketingGallery(ui.root, projectId, unitId);
  const cards = ui.descendants().filter(item => item.className === 'marketing-gallery-card');
  const handles = ui.descendants().filter(item => item.className === 'marketing-gallery-photo-handle');
  const grid = ui.descendants().find(item => item.className === 'marketing-gallery-manage-grid');
  ui.context.document.elementFromPoint = () => ({ closest: () => cards[0] });
  await handles[2].dispatch('pointerdown', { button: 0, pointerId: 7, clientX: 0, clientY: 0 });
  await grid.dispatch('pointermove', { pointerId: 7, clientX: 10, clientY: 10 });
  expect(grid.children).toEqual([cards[2], cards[0], cards[1]]);
  expect(cards[2].children.find(item => item.tag === 'strong').textContent).toBe('Cover photo');
  expect(ui.bodyDescendants().some(item => item.className === 'marketing-gallery-drag-preview')).toBe(true);
  expect(ui.requests.some(item => item.options.method === 'PUT')).toBe(false);
  await grid.dispatch('pointerup', { pointerId: 7 });
  expect(ui.bodyDescendants().some(item => item.className === 'marketing-gallery-drag-preview')).toBe(false);
  const request = ui.requests.find(item => item.options.method === 'PUT');
  expect(request.url).toContain(`?unitId=${unitId}`);
  expect(JSON.parse(request.options.body)).toEqual({ photoIds: ['c', 'a', 'b'], revision: 4 });
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-tile').children[0].src).toBe('/uploads/c.webp');
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-manage').open).toBe(true);
  expect(ui.descendants().filter(item => item.className === 'marketing-gallery-photo-handle')[0].focus).toHaveBeenCalled();
});

test('keyboard reordering saves the order, while a cancelled drag does not', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, revision: 3, photos: [
    { _id: 'a', url: '/uploads/a.webp' }, { _id: 'b', url: '/uploads/b.webp' }
  ] }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const handles = ui.descendants().filter(item => item.className === 'marketing-gallery-photo-handle');
  const cards = ui.descendants().filter(item => item.className === 'marketing-gallery-card');
  const grid = ui.descendants().find(item => item.className === 'marketing-gallery-manage-grid');
  ui.context.document.elementFromPoint = () => ({ closest: () => cards[1] });
  await handles[0].dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  await grid.dispatch('pointermove', { pointerId: 1, clientX: 10, clientY: 10 });
  expect(grid.children).toEqual([cards[1], cards[0]]);
  await grid.dispatch('pointercancel', { pointerId: 1 });
  await grid.dispatch('pointerup', { pointerId: 1 });
  expect(grid.children).toEqual(cards);
  expect(ui.bodyDescendants().some(item => item.className === 'marketing-gallery-drag-preview')).toBe(false);
  expect(ui.requests.some(item => item.options.method === 'PUT')).toBe(false);
  await handles[1].dispatch('keydown', { key: 'ArrowLeft' });
  expect(JSON.parse(ui.requests.find(item => item.options.method === 'PUT').options.body))
    .toEqual({ photoIds: ['b', 'a'], revision: 3 });
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-status').textContent)
    .toBe('Photo moved to position 1 of 2.');
});

test('dragging later moves the photo after its target and dropping outside does nothing', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, revision: 1, photos:
    ['a', 'b', 'c'].map(id => ({ _id: id, url: `/uploads/${id}.webp` }))
  }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const cards = ui.descendants().filter(item => item.className === 'marketing-gallery-card');
  const handle = ui.descendants().find(item => item.className === 'marketing-gallery-photo-handle');
  const grid = ui.descendants().find(item => item.className === 'marketing-gallery-manage-grid');
  ui.context.document.elementFromPoint = () => ({ closest: () => cards[2] });
  await handle.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  await grid.dispatch('pointermove', { pointerId: 1, clientX: 10, clientY: 10 });
  ui.context.document.elementFromPoint = () => null;
  await grid.dispatch('pointermove', { pointerId: 1, clientX: 20, clientY: 20 });
  await grid.dispatch('pointerup', { pointerId: 1 });
  expect(grid.children).toEqual(cards);
  expect(ui.requests.some(item => item.options.method === 'PUT')).toBe(false);
  ui.context.document.elementFromPoint = () => ({ closest: () => cards[2] });
  await handle.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 0, clientY: 0 });
  await grid.dispatch('pointermove', { pointerId: 2, clientX: 10, clientY: 10 });
  await grid.dispatch('pointerup', { pointerId: 2 });
  expect(JSON.parse(ui.requests.find(item => item.options.method === 'PUT').options.body))
    .toEqual({ photoIds: ['b', 'c', 'a'], revision: 1 });
});

test('a failed reorder keeps the existing order and offers a reload', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, revision: 3, photos: [
    { _id: 'a', url: '/uploads/a.webp' }, { _id: 'b', url: '/uploads/b.webp' }
  ] }]);
  const request = ui.context.managerSessionRequest.getMockImplementation();
  ui.context.managerSessionRequest.mockImplementation((url, options) => options.method === 'PUT'
    ? Promise.resolve({ ok: false, json: async () => ({ message: 'Gallery changed' }) })
    : request(url, options));
  await ui.context.loadMarketingGallery(ui.root, projectId);
  const cards = ui.descendants().filter(item => item.className === 'marketing-gallery-card');
  const grid = ui.descendants().find(item => item.className === 'marketing-gallery-manage-grid');
  const handle = ui.descendants().filter(item => item.className === 'marketing-gallery-photo-handle')[1];
  ui.context.document.elementFromPoint = () => ({ closest: () => cards[0] });
  await handle.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  await grid.dispatch('pointermove', { pointerId: 1, clientX: 10, clientY: 10 });
  expect(grid.children).toEqual([cards[1], cards[0]]);
  await grid.dispatch('pointerup', { pointerId: 1 });
  const status = ui.descendants().find(item => item.className === 'marketing-gallery-status');
  expect(status.textContent).toContain('Gallery changed');
  expect(status.children.some(item => item.textContent === 'Reload photos')).toBe(true);
  expect(ui.descendants().find(item => item.className === 'marketing-gallery-tile').children[0].src).toBe('/uploads/a.webp');
  expect(grid.children).toEqual(cards);
  expect(cards[0].children.find(item => item.tag === 'strong').textContent).toBe('Cover photo');
  expect(handle.focus).toHaveBeenCalledTimes(2);
});

test('single photo viewer disables previous and next navigation', async () => {
  const ui = galleryUi([{ listingId: '110-webb', unitId: null, photos: [], fallbackPhotos: [{ url: '/images/one.jpg' }] }]);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  await ui.descendants().find(item => item.className === 'marketing-gallery-view-all').dispatch('click');
  const nodes = ui.bodyDescendants();
  expect(nodes.find(item => item.attributes['aria-label'] === 'Previous photo').disabled).toBe(true);
  expect(nodes.find(item => item.attributes['aria-label'] === 'Next photo').disabled).toBe(true);
  expect(nodes.find(item => item.tag === 'img').src).toBe('/images/one.jpg');
});

test('manager can select a listing manually when no address matches', async () => {
  const ui = galleryUi([], false);
  await ui.context.loadMarketingGallery(ui.root, projectId);
  await ui.descendants().find(item => item.textContent === 'Map website listing').dispatch('click');
  const listingSelect = ui.descendants().find(item => item.tag === 'select');
  expect(listingSelect.value).toBe('');
  listingSelect.value = '110-webb';
  await listingSelect.dispatch('change');
  await ui.descendants().find(item => item.tag === 'form').dispatch('submit');
  expect(JSON.parse(ui.requests.find(request => request.url.endsWith('/mapping')).options.body)).toEqual({ listingId: '110-webb', units: { '101': unitId } });
});

function homepage(fetchImpl) {
  const source = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const start = source.indexOf('async function hydrateMarketingGalleries()');
  const end = source.indexOf('// Hydrate unit availability', start);
  const property = { id: 'listing', hero: '/old.jpg', heroPhotos: ['/old.jpg'], photos: ['/old.jpg'] };
  const record = { key: 'listing::101', photos: ['/old-unit.jpg'] };
  const context = {
    multifamily: [property], singlefamily: [], allRecords: [record], fetch: fetchImpl,
    AbortController, setTimeout, clearTimeout, console,
    document: { createElement: () => ({ setAttribute() {}, style: {} }), body: { prepend() {} } }
  };
  vm.runInNewContext(source.slice(start, end), context);
  return { ...context, property, record };
}

test('empty property and unit galleries fall back to their existing photos', async () => {
  const page = homepage(async () => ({ ok: true, json: async () => ({ galleries: [
    { listingId: 'listing', unitLabel: null, photos: [] },
    { listingId: 'listing', unitLabel: '101', photos: [] }
  ] }) }));
  await page.hydrateMarketingGalleries();
  expect(page.property.hero).toBe('/old.jpg');
  expect(page.property.heroPhotos).toEqual(['/old.jpg']);
  expect(page.record.photos).toEqual(['/old-unit.jpg']);
});

test('homepage uses thumbnails on cards and original photos in unit galleries', async () => {
  const page = homepage(async () => ({ ok: true, json: async () => ({ galleries: [
    { listingId: 'listing', unitLabel: null, photos: [{ url: '/full.webp', thumbnail: '/thumb.webp' }] },
    { listingId: 'listing', unitLabel: '101', photos: [{ url: '/unit.webp', thumbnail: '/unit-thumb.webp' }] }
  ] }) }));
  await page.hydrateMarketingGalleries();
  expect(page.property.hero).toBe('/thumb.webp');
  expect(page.property.heroPhotos).toEqual(['/full.webp']);
  expect(page.record.photos).toEqual(['/unit.webp']);
});

test('property and unit galleries fall back independently', async () => {
  const page = homepage(async () => ({ ok: true, json: async () => ({ galleries: [
    { listingId: 'listing', unitLabel: null, photos: [] },
    { listingId: 'listing', unitLabel: '101', photos: [{ url: '/unit.webp', thumbnail: '/unit-thumb.webp' }] }
  ] }) }));
  await page.hydrateMarketingGalleries();
  expect(page.property.hero).toBe('/old.jpg');
  expect(page.record.photos).toEqual(['/unit.webp']);
});

test('a populated property gallery does not replace an empty unit gallery fallback', async () => {
  const page = homepage(async () => ({ ok: true, json: async () => ({ galleries: [
    { listingId: 'listing', unitLabel: null, photos: [{ url: '/full.webp', thumbnail: '/thumb.webp' }] },
    { listingId: 'listing', unitLabel: '101', photos: [] }
  ] }) }));
  await page.hydrateMarketingGalleries();
  expect(page.property.hero).toBe('/thumb.webp');
  expect(page.record.photos).toEqual(['/old-unit.jpg']);
});

test('homepage restores existing photos while the gallery service is unavailable', async () => {
  const page = homepage(async () => ({ ok: false, status: 503 }));
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try { await page.hydrateMarketingGalleries(); }
  finally { error.mockRestore(); }
  expect(page.property.hero).toBe('/old.jpg');
  expect(page.record.photos).toEqual(['/old-unit.jpg']);
});

test('homepage restores existing photos if the gallery response is incomplete', async () => {
  const page = homepage(async () => ({ ok: true, json: async () => ({ galleries: [
    { listingId: 'listing', unitLabel: null, photos: [{ url: '/full.webp', thumbnail: '/thumb.webp' }] },
    { listingId: 'listing', unitLabel: '101' }
  ] }) }));
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try { await page.hydrateMarketingGalleries(); }
  finally { error.mockRestore(); }
  expect(page.property.hero).toBe('/old.jpg');
  expect(page.record.photos).toEqual(['/old-unit.jpg']);
});
