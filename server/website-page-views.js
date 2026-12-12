'use strict';

module.exports = function registerWebsitePageViews({ app, mongoose, authenticateManagerProfile }) {
  const schema = new mongoose.Schema({
    _id: String,
    pageViews: { type: Number, default: 0 }
  }, { versionKey: false });
  const Counter = mongoose.models.WebsitePageViewCounter || mongoose.model('WebsitePageViewCounter', schema);

  app.post('/api/public/index-page-views', async (req, res) => {
    try {
      await Counter.updateOne({ _id: 'index' }, { $inc: { pageViews: 1 } }, { upsert: true });
      res.set('Cache-Control', 'no-store').sendStatus(204);
    } catch (error) {
      console.error('Unable to record homepage page view:', error);
      res.status(500).json({ message: 'Unable to record page view.' });
    }
  });

  app.get('/api/website/index-page-views', authenticateManagerProfile, async (req, res) => {
    try {
      const counter = await Counter.findById('index').lean();
      res.set('Cache-Control', 'no-store').json({ pageViews: counter ? counter.pageViews : 0 });
    } catch (error) {
      console.error('Unable to load homepage page views:', error);
      res.status(500).json({ message: 'Unable to load page views.' });
    }
  });
};
