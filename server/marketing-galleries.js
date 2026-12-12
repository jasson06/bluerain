'use strict';

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');

function isExistingSitePhoto(photo) {
  return /^\/?images\//.test(String(photo.url || ''));
}

function uploadedGallery(gallery) {
  return { ...gallery, photos: gallery.photos.filter(photo => !isExistingSitePhoto(photo)) };
}

function existingSitePhotos(listing, gallery) {
  if (!listing) return [];
  let urls;
  if (!gallery.unitId) urls = listing.heroPhotos;
  else if (!listing.units) urls = listing.photos;
  else {
    const unitPhotos = listing.photosByUnit && listing.photosByUnit[gallery.unitLabel];
    urls = Array.isArray(unitPhotos) && unitPhotos.length ? unitPhotos : listing.photos;
  }
  return (urls || []).map(url => ({
    url: url.startsWith('images/') ? `/${url}` : url,
    thumbnail: url.startsWith('images/') ? `/${url}` : url
  }));
}

function createGalleryModel(mongoose) {
  const photoSchema = new mongoose.Schema({
    url: { type: String, required: true },
    thumbnail: { type: String, required: true }
  });
  const gallerySchema = new mongoose.Schema({
    listingId: { type: String, required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    unitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Unit', default: null },
    unitLabel: { type: String, default: '' },
    photos: { type: [photoSchema], default: [] },
    revision: { type: Number, default: 0 }
  }, { timestamps: true });
  gallerySchema.index({ listingId: 1, unitId: 1 }, { unique: true });
  gallerySchema.index({ listingId: 1, unitLabel: 1 }, { unique: true });
  return mongoose.models.MarketingGallery || mongoose.model('MarketingGallery', gallerySchema);
}

function registerMarketingGalleries({ app, mongoose, Project, Unit, uploadDir, authenticateManagerProfile }) {
  const Gallery = createGalleryModel(mongoose);
  const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } }).single('photo');
  let activeUploads = 0;

  function failure(res, error) {
    console.error('Marketing gallery error:', error);
    res.status(500).json({ message: 'Unable to update or load photos.' });
  }

  async function context(req, res) {
    const { projectId, listingId } = req.params;
    const unitId = req.query.unitId || null;
    if (!mongoose.isValidObjectId(projectId) || (unitId && !mongoose.isValidObjectId(unitId))) {
      res.status(400).json({ message: 'Invalid property or unit ID.' });
      return null;
    }
    const parent = await Gallery.findOne({ projectId, listingId, unitId: null }).lean();
    if (!parent) {
      res.status(404).json({ message: 'Listing is not linked to this property.' });
      return null;
    }
    let unit = null;
    if (unitId) {
      unit = await Unit.findOne({ _id: unitId, projectId }).lean();
      if (!unit) {
        res.status(404).json({ message: 'Unit not found in this property.' });
        return null;
      }
    }
    return { projectId, listingId, unitId, unit };
  }

  app.get('/api/public/marketing-galleries', async (req, res) => {
    try {
      const galleries = await Gallery.find({}).select('listingId unitId unitLabel photos').lean();
      res.set('Cache-Control', 'no-store');
      res.json({ galleries: galleries.map(g => ({
        listingId: g.listingId, unitLabel: g.unitId ? g.unitLabel : null,
        photos: g.photos.filter(p => !isExistingSitePhoto(p)).map(p => ({ url: p.url, thumbnail: p.thumbnail }))
      })) });
    } catch (error) { failure(res, error); }
  });

  app.get('/api/marketing-galleries/property-covers', authenticateManagerProfile, async (req, res) => {
    try {
      if (typeof req.query.projectIds !== 'string') return res.status(400).json({ message: 'Select valid properties.' });
      const requestedIds = req.query.projectIds.split(',').map(id => id.trim().toLowerCase());
      if (requestedIds.length > 50 || requestedIds.some(id => !mongoose.isValidObjectId(id))) {
        return res.status(400).json({ message: 'Select up to 50 valid properties.' });
      }
      const ids = [...new Set(requestedIds)];
      const galleries = await Gallery.find({ projectId: { $in: ids }, unitId: null })
        .select('projectId listingId unitId photos').sort({ _id: 1 }).lean();
      const covers = new Map();
      let listings;
      for (const gallery of galleries) {
        const id = String(gallery.projectId);
        if (covers.has(id)) continue;
        const uploaded = gallery.photos.filter(photo => !isExistingSitePhoto(photo));
        if (uploaded.length) covers.set(id, uploaded[0].thumbnail);
        else {
          if (!listings) {
            const source = require('./migrate-marketing-galleries').readListings();
            listings = [...source.multifamily, ...source.singlefamily];
          }
          const fallback = existingSitePhotos(listings.find(listing => listing.id === gallery.listingId), gallery);
          covers.set(id, fallback[0]?.thumbnail || null);
        }
      }
      res.set('Cache-Control', 'no-store');
      res.json({ covers: ids.map(id => ({ projectId: id, thumbnail: covers.get(id) || null })) });
    } catch (error) { failure(res, error); }
  });

  app.get('/api/marketing-galleries/:projectId', authenticateManagerProfile, async (req, res) => {
    try {
      const { projectId } = req.params;
      if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid property ID.' });
      if (!await Project.exists({ _id: projectId })) return res.status(404).json({ message: 'Property not found.' });
      const galleries = await Gallery.find({ projectId }).select('listingId unitId unitLabel photos revision').sort({ _id: 1 }).lean();
      const { readListings } = require('./migrate-marketing-galleries');
      const source = readListings();
      const listings = [...source.multifamily, ...source.singlefamily];
      res.set('Cache-Control', 'no-store');
      res.json({ galleries: galleries.map(gallery => ({
        ...uploadedGallery(gallery),
        fallbackPhotos: existingSitePhotos(listings.find(listing => listing.id === gallery.listingId), gallery)
      })) });
    } catch (error) { failure(res, error); }
  });

  app.get('/api/marketing-galleries/:projectId/mapping-options', authenticateManagerProfile, async (req, res) => {
    try {
      const projectId = req.params.projectId.toLowerCase();
      if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid property ID.' });
      const project = await Project.findById(projectId).lean();
      if (!project) return res.status(404).json({ message: 'Property not found.' });
      const [projects, units, existing] = await Promise.all([
        Project.find({ type: { $regex: /family/i } }).select('_id type address').lean(),
        Unit.find({ projectId }).select('_id number').lean(),
        Gallery.find({}).select('listingId projectId unitId unitLabel').lean()
      ]);
      const { readListings, suggestMappings, suggestUnits } = require('./migrate-marketing-galleries');
      const listings = readListings();
      const suggestions = suggestMappings(listings, projects, units).mapping;
      res.set('Cache-Control', 'no-store');
      res.json({
        property: { name: project.name, address: project.address },
        units: units.map(unit => ({ id: String(unit._id), number: String(unit.number == null ? '' : unit.number) })),
        listings: [...listings.multifamily, ...listings.singlefamily].map(listing => {
          const matches = existing.filter(gallery => gallery.listingId === listing.id);
          const parent = matches.find(gallery => !gallery.unitId);
          return {
            id: listing.id, name: listing.name, address: listing.address,
            labels: listing.units || ['home'],
            suggested: suggestions[listing.id].projectId === projectId,
            suggestedUnits: suggestUnits(listing, units),
            linked: !!parent && String(parent.projectId) === projectId,
            unavailable: matches.some(gallery => String(gallery.projectId) !== projectId),
            existingUnits: Object.fromEntries(matches.filter(gallery => gallery.unitId && String(gallery.projectId) === projectId)
              .map(gallery => [gallery.unitLabel, String(gallery.unitId)]))
          };
        })
      });
    } catch (error) { failure(res, error); }
  });

  app.post('/api/marketing-galleries/:projectId/mapping', authenticateManagerProfile, async (req, res) => {
    try {
      const projectId = req.params.projectId.toLowerCase();
      if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ message: 'Invalid property ID.' });
      if (!await Project.exists({ _id: projectId })) return res.status(404).json({ message: 'Property not found.' });
      const { listingId, units: requestedUnits } = req.body || {};
      if (typeof listingId !== 'string' || !requestedUnits || typeof requestedUnits !== 'object' || Array.isArray(requestedUnits)) {
        return res.status(400).json({ message: 'Select a website listing and valid unit mappings.' });
      }
      const { readListings, saveGalleryMappings } = require('./migrate-marketing-galleries');
      const source = readListings();
      const listing = [...source.multifamily, ...source.singlefamily].find(item => item.id === listingId);
      if (!listing) return res.status(404).json({ message: 'Website listing not found.' });
      const labels = listing.units || ['home'];
      const entries = Object.entries(requestedUnits).filter(([, id]) => id !== '');
      if (Object.keys(requestedUnits).some(label => !labels.includes(label)) ||
          entries.some(([, id]) => typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) ||
          new Set(entries.map(([, id]) => id.toLowerCase())).size !== entries.length) {
        return res.status(400).json({ message: 'Select a different valid unit for each website unit.' });
      }
      const [units, existing] = await Promise.all([
        Unit.find({ projectId }).select('_id number').lean(),
        Gallery.find({ listingId }).select('listingId projectId unitId unitLabel').lean()
      ]);
      const availableIds = new Set(units.map(unit => String(unit._id)));
      if (entries.some(([, id]) => !availableIds.has(id.toLowerCase()))) {
        return res.status(400).json({ message: 'Each selected unit must belong to this property.' });
      }
      if (existing.some(gallery => String(gallery.projectId) !== projectId) ||
          entries.some(([label, id]) => existing.some(gallery => gallery.unitId &&
            ((gallery.unitLabel === label && String(gallery.unitId) !== id.toLowerCase()) ||
             (gallery.unitLabel !== label && String(gallery.unitId) === id.toLowerCase()))))) {
        return res.status(409).json({ message: 'This listing or unit is already linked to a different mapping.' });
      }
      const galleries = [{ listingId, projectId, unitId: null, unitLabel: '', photos: [] }];
      for (const [label, unitId] of entries) {
        galleries.push({ listingId, projectId, unitId, unitLabel: label, photos: [] });
      }
      await saveGalleryMappings({ Gallery, galleries });
      res.json({ message: 'Website listing linked. Existing galleries were preserved.' });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: 'The listing or unit was linked elsewhere. Reload and review the mapping.' });
      console.error('Website listing mapping error:', error);
      res.status(500).json({ message: 'Unable to finish linking. Some galleries may already be linked; reload and retry.' });
    }
  });

  app.post('/api/marketing-galleries/:projectId/:listingId/photos', authenticateManagerProfile, async (req, res) => {
    let ctx;
    try {
      ctx = await context(req, res);
      if (ctx?.unitId && !await Gallery.findOne({ projectId: ctx.projectId, listingId: ctx.listingId, unitId: ctx.unitId }).lean()) {
        return res.status(409).json({ message: 'Link this unit to the website listing before uploading photos.' });
      }
    }
    catch (error) { return failure(res, error); }
    if (!ctx) return;
    if (activeUploads >= 2) return res.status(503).json({ message: 'Photo processing is busy. Please retry.' });
    activeUploads++;
    let files = [], databaseWriteStarted = false;
    try {
      await new Promise((resolve, reject) => {
        const aborted = () => reject(new Error('Photo upload was interrupted.'));
        req.once('aborted', aborted);
        parser(req, res, error => {
          req.removeListener('aborted', aborted);
          if (error) reject(error); else resolve();
        });
      });
      if (!req.file) return res.status(400).json({ message: 'Select a photo.' });
      let original, thumbnail;
      try {
        const image = require('sharp')(req.file.buffer, { limitInputPixels: 60 * 1000 * 1000, failOn: 'error' });
        const metadata = await image.metadata();
        if (!['jpeg', 'png', 'webp', 'gif'].includes(metadata.format)) return res.status(415).json({ message: 'Use a JPEG, PNG, WebP or GIF photo.' });
        [original, thumbnail] = await Promise.all([
          image.clone().rotate().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
          image.clone().rotate().resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer()
        ]);
      } catch (error) {
        return res.status(422).json({ message: 'Photo could not be decoded or is too large.' });
      }
      const dir = path.join(uploadDir, 'marketing');
      await fs.mkdir(dir, { recursive: true });
      const id = crypto.randomUUID();
      const originalPath = path.join(dir, `${id}.webp`);
      const thumbnailPath = path.join(dir, `${id}-thumb.webp`);
      await fs.writeFile(originalPath, original, { flag: 'wx' });
      files.push(originalPath);
      await fs.writeFile(thumbnailPath, thumbnail, { flag: 'wx' });
      files.push(thumbnailPath);
      const photo = { url: `/uploads/marketing/${id}.webp`, thumbnail: `/uploads/marketing/${id}-thumb.webp` };
      databaseWriteStarted = true;
      const gallery = await Gallery.findOneAndUpdate(
        { listingId: ctx.listingId, projectId: ctx.projectId, unitId: ctx.unitId },
        { $setOnInsert: { unitLabel: ctx.unit ? String(ctx.unit.number) : '' }, $push: { photos: photo }, $inc: { revision: 1 } },
        { upsert: true, new: true, runValidators: true }
      ).lean();
      files = [];
      res.status(201).json({ gallery: uploadedGallery(gallery) });
    } catch (error) {
      if (!databaseWriteStarted) {
        await Promise.all(files.map(file => fs.unlink(file).catch(unlinkError => { if (unlinkError.code !== 'ENOENT') console.error('Photo cleanup failed:', unlinkError); })));
      }
      if (error instanceof multer.MulterError) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 20 MB or smaller.' : 'Unable to read photo upload.' });
      if (error.code === 11000) return res.status(409).json({ message: 'A gallery already uses this unit label. Reload and review the listing mapping.' });
      failure(res, error);
    } finally { activeUploads--; }
  });

  app.put('/api/marketing-galleries/:projectId/:listingId/photos', authenticateManagerProfile, async (req, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      const { photoIds, revision } = req.body || {};
      if (!Array.isArray(photoIds) || !Number.isInteger(revision) || photoIds.some(id => !mongoose.isValidObjectId(id)) || new Set(photoIds).size !== photoIds.length) {
        return res.status(400).json({ message: 'Invalid photo order.' });
      }
      const filter = { listingId: ctx.listingId, projectId: ctx.projectId, unitId: ctx.unitId };
      const gallery = await Gallery.findOne(filter).lean();
      if (!gallery) return res.status(404).json({ message: 'Gallery not found.' });
      const byId = new Map(gallery.photos.filter(photo => !isExistingSitePhoto(photo)).map(photo => [String(photo._id), photo]));
      if (gallery.revision !== revision || photoIds.some(id => !byId.has(id)) || photoIds.length !== byId.size) {
        return res.status(409).json({ message: 'Gallery changed. Reload and try again.' });
      }
      const ordered = photoIds.map(id => byId.get(id));
      let index = 0;
      const updated = await Gallery.findOneAndUpdate({ ...filter, revision }, {
        $set: { photos: gallery.photos.map(photo => isExistingSitePhoto(photo) ? photo : ordered[index++]) }, $inc: { revision: 1 }
      }, { new: true }).lean();
      if (!updated) return res.status(409).json({ message: 'Gallery changed. Reload and try again.' });
      res.json({ gallery: uploadedGallery(updated) });
    } catch (error) { failure(res, error); }
  });

  app.delete('/api/marketing-galleries/:projectId/:listingId/photos/:photoId', authenticateManagerProfile, async (req, res) => {
    try {
      const ctx = await context(req, res);
      if (!ctx) return;
      if (!mongoose.isValidObjectId(req.params.photoId)) return res.status(400).json({ message: 'Invalid photo ID.' });
      const current = await Gallery.findOne({ listingId: ctx.listingId, projectId: ctx.projectId, unitId: ctx.unitId }).lean();
      const photo = current?.photos.find(item => String(item._id).toLowerCase() === req.params.photoId.toLowerCase());
      if (!photo) return res.status(404).json({ message: 'Photo not found.' });
      if (isExistingSitePhoto(photo)) return res.status(403).json({ message: 'Existing website photos cannot be removed here.' });
      const gallery = await Gallery.findOneAndUpdate({
        listingId: ctx.listingId, projectId: ctx.projectId, unitId: ctx.unitId, 'photos._id': req.params.photoId
      }, { $pull: { photos: { _id: req.params.photoId } }, $inc: { revision: 1 } }, { new: true }).lean();
      if (!gallery) return res.status(404).json({ message: 'Photo not found.' });
      res.json({ gallery: uploadedGallery(gallery) });
    } catch (error) { failure(res, error); }
  });

  return Gallery;
}

module.exports = registerMarketingGalleries;
module.exports.createGalleryModel = createGalleryModel;
