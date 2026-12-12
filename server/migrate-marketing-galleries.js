'use strict';

// Generate reviewable mappings for existing website listings.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const mongoose = require('mongoose');
const { createGalleryModel } = require('./marketing-galleries');

function readListings() {
  const source = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const placeholderStart = source.indexOf('    const placeholderPhotos = [');
  const start = source.indexOf('    const multifamily = [');
  const end = source.indexOf('    // Build records used by Availability', start);
  if (placeholderStart < 0 || start < 0 || end < 0 || placeholderStart >= start) throw new Error('Unable to locate the existing listing data.');
  return JSON.parse(vm.runInNewContext(
    source.slice(placeholderStart, start) + source.slice(start, end) + '\nJSON.stringify({ multifamily, singlefamily })',
    { money: String },
    { timeout: 1000 }
  ));
}

function template(listings) {
  return Object.fromEntries([
    ...listings.multifamily.map(p => [p.id, { name: p.name, address: p.address, projectId: '', units: Object.fromEntries(p.units.map(u => [u, ''])) }]),
    ...listings.singlefamily.map(p => [p.id, { name: p.name, address: p.address, projectId: '', units: { home: '' } }])
  ]);
}

function validMappingId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

function addressWords(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function streetKey(value) {
  const words = addressWords(value).split(' ');
  const suffixes = { st: 'street', ave: 'avenue', blvd: 'boulevard', dr: 'drive', ln: 'lane', rd: 'road', ct: 'court', cir: 'circle', pl: 'place', pkwy: 'parkway' };
  const directions = { north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };
  const last = words.length - 1;
  if (directions[words[1]]) words[1] = directions[words[1]];
  if (directions[words[last]]) words[last] = directions[words[last]];
  const suffixIndex = /^(n|s|e|w|ne|nw|se|sw)$/.test(words[last]) ? last - 1 : last;
  if (suffixes[words[suffixIndex]]) words[suffixIndex] = suffixes[words[suffixIndex]];
  return words.join(' ');
}

function listingAddress(value) {
  const parts = String(value || '').split(',').map(part => part.trim());
  if (parts.length !== 3) return null;
  const stateZip = parts[2].match(/^([a-z]{2})\s+(\d{5})(?:-\d{4})?$/i);
  if (!stateZip || !parts[0] || !parts[1]) return null;
  return { street: streetKey(parts[0]), city: addressWords(parts[1]), state: stateZip[1].toLowerCase(), zip: stateZip[2] };
}

function projectMatchesAddress(project, address) {
  const candidate = project.address || {};
  const line1 = candidate.addressLine1 || candidate.line1;
  const line2 = candidate.addressLine2 || candidate.line2;
  const zip = String(candidate.zip || '').trim();
  return !!address && /family/i.test(String(project.type || '')) && !!line1 && !String(line2 || '').trim() &&
    streetKey(line1) === address.street &&
    addressWords(candidate.city) === address.city &&
    addressWords(candidate.state) === address.state &&
    (!zip || (/^\d{5}(?:-\d{4})?$/.test(zip) && zip.slice(0, 5) === address.zip));
}

function suggestUnits(listing, units) {
  const labels = listing.units || ['home'];
  return Object.fromEntries(labels.map(label => {
    const key = String(label).trim().toUpperCase();
    const isHome = !Array.isArray(listing.units);
    const matches = isHome ? units : units.filter(unit => String(unit.number == null ? '' : unit.number).trim().toUpperCase() === key);
    const duplicate = !isHome && labels.filter(item => String(item).trim().toUpperCase() === key).length > 1;
    return [label, matches.length === 1 && !duplicate ? String(matches[0]._id) : ''];
  }));
}

function suggestMappings(listings, projects, units) {
  const mapping = template(listings);
  const warnings = [];
  for (const listing of [...listings.multifamily, ...listings.singlefamily]) {
    const matches = projects.filter(project => projectMatchesAddress(project, listingAddress(listing.address)));
    if (matches.length !== 1) {
      warnings.push(`${listing.id}: ${matches.length ? 'multiple projects match the address' : 'no project matches the address'}; map manually`);
      continue;
    }
    const project = matches[0];
    const row = mapping[listing.id];
    row.projectId = String(project._id);
    const projectUnits = units.filter(unit => String(unit.projectId) === row.projectId);
    row.units = suggestUnits(listing, projectUnits);
    for (const [label, id] of Object.entries(row.units)) {
      if (!id) warnings.push(`${listing.id}/${label}: unit match is missing or ambiguous; map manually`);
    }
  }
  return { mapping, warnings };
}

async function saveGalleryMappings({ Gallery, galleries }) {
  await Gallery.createIndexes();
  for (const gallery of galleries) {
    await Gallery.updateOne(
      { listingId: gallery.listingId, projectId: gallery.projectId, unitId: gallery.unitId, unitLabel: gallery.unitLabel },
      { $setOnInsert: gallery }, { upsert: true }
    );
  }
}

async function main() {
  const listings = readListings();
  if (process.argv[2] === '--template') {
    process.stdout.write(JSON.stringify(template(listings), null, 2) + '\n');
    return;
  }
  if (!['--suggest', '--check', '--apply', '--check-ready', '--apply-ready'].includes(process.argv[2])) {
    throw new Error('Use --template, --suggest, --check, --apply, --check-ready, or --apply-ready.');
  }
  if (process.argv[2] !== '--suggest' && !process.argv[3]) throw new Error('A reviewed mapping JSON file is required.');
  const mapping = process.argv[2] === '--suggest' ? null : JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  require('dotenv').config();
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  const projects = mongoose.connection.collection('projects');
  const units = mongoose.connection.collection('units');
  if (process.argv[2] === '--suggest') {
    const projectRows = await projects.find({ type: { $regex: /family/i } }, { projection: { _id: 1, type: 1, address: 1 } }).toArray();
    const unitRows = await units.find({ projectId: { $in: projectRows.map(project => project._id) } }, { projection: { _id: 1, projectId: 1, number: 1 } }).toArray();
    const result = suggestMappings(listings, projectRows, unitRows);
    result.warnings.forEach(warning => console.error(warning));
    process.stdout.write(JSON.stringify(result.mapping, null, 2) + '\n');
    return;
  }
  const Gallery = createGalleryModel(mongoose);
  const result = [];
  const errors = [];
  const skipped = [];
  const readyOnly = process.argv[2].endsWith('-ready');
  const applying = process.argv[2] === '--apply' || process.argv[2] === '--apply-ready';
  for (const listing of [...listings.multifamily, ...listings.singlefamily]) {
    const row = mapping[listing.id];
    if (readyOnly) {
      const values = [row?.projectId, ...(listing.units || ['home']).map(label => row?.units?.[label])];
      const invalid = values.some(value => value != null && value !== '' && !validMappingId(value));
      if (invalid) {
        errors.push(`${listing.id}: mapping contains an invalid ID`);
        continue;
      }
      if (values.some(value => value == null || value === '')) {
        skipped.push(listing.id);
        continue;
      }
    }
    if (!row || !validMappingId(row.projectId)) {
      errors.push(`${listing.id}: provide a projectId`);
      continue;
    }
    const projectId = new mongoose.Types.ObjectId(row.projectId);
    const project = await projects.findOne({ _id: projectId });
    if (!project) {
      errors.push(`${listing.id}: project not found`);
      continue;
    }
    const address = project.address || {};
    const projectAddress = [address.addressLine1 || address.line1, address.addressLine2 || address.line2, address.city, address.state, address.zip].filter(Boolean).join(', ');
    console.log(`${listing.id}: ${listing.address} -> ${project.name} (${projectAddress || 'no address'}) [${row.projectId}]`);
    result.push({ listingId: listing.id, projectId, unitId: null, unitLabel: '', photos: [] });
    const labels = listing.units || ['home'];
    const seenUnits = new Set();
    for (const label of labels) {
      const id = row.units && row.units[label];
      if (!validMappingId(id)) {
        errors.push(`${listing.id}/${label}: provide a unit ID`);
        continue;
      }
      const unitId = new mongoose.Types.ObjectId(id);
      if (seenUnits.has(String(unitId))) {
        errors.push(`${listing.id}/${label}: the same unit is mapped more than once in this listing`);
        continue;
      }
      seenUnits.add(String(unitId));
      const unit = await units.findOne({ _id: unitId, projectId });
      if (!unit) {
        errors.push(`${listing.id}/${label}: unit not found in project`);
        continue;
      }
      console.log(`${listing.id}/${label} -> ${row.projectId} / ${id} (backend unit ${unit.number})`);
      result.push({ listingId: listing.id, projectId, unitId, unitLabel: label, photos: [] });
    }
  }
  if (errors.length) throw new Error(`Mapping needs review:\n${errors.join('\n')}`);
  if (skipped.length) console.warn(`Skipped listings needing manual mapping: ${skipped.join(', ')}`);
  if (!result.length) throw new Error('No complete listings are ready for mapping.');
  for (const gallery of result) {
    const existing = await Gallery.findOne({ listingId: gallery.listingId, unitId: gallery.unitId }).lean();
    if (existing && (String(existing.projectId) !== String(gallery.projectId) || existing.unitLabel !== gallery.unitLabel)) {
      throw new Error(`${gallery.listingId}/${gallery.unitLabel || 'property'}: existing gallery has a different mapping`);
    }
    const sameLabel = await Gallery.findOne({ listingId: gallery.listingId, unitLabel: gallery.unitLabel }).lean();
    if (sameLabel && String(sameLabel.unitId) !== String(gallery.unitId)) {
      throw new Error(`${gallery.listingId}/${gallery.unitLabel || 'property'}: label is already mapped to a different unit`);
    }
  }
  console.log(`Validated ${result.length} galleries. ${applying ? 'Saving missing mappings.' : 'No changes made.'}`);
  if (applying) {
    await saveGalleryMappings({ Gallery, galleries: result });
  }
}

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
}

module.exports = { readListings, template, suggestUnits, suggestMappings, saveGalleryMappings, main };
