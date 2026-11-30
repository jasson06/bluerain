const fs = require('fs');
const path = require('path');

module.exports = function readFinancialsSource() {
  const dir = path.join(__dirname, '../../dist');
  const page = fs.readFileSync(path.join(dir, 'project-financials.html'), 'utf8');
  const segments = [];
  for (const name of ['shared', 'expenses', 'bills', 'jobs', 'init']) {
    const source = fs.readFileSync(path.join(dir, 'financials', `${name}.js`), 'utf8');
    const matches = [...source.matchAll(/\/\* Financials source segment (\d+)\. \*\//g)];
    matches.forEach((match, index) => {
      segments.push({
        order: Number(match[1]),
        code: source.slice(match.index + match[0].length, matches[index + 1]?.index ?? source.length)
      });
    });
  }
  // Preserve the legacy extraction boundaries while executing the actual feature sources.
  return page + segments.sort((a, b) => a.order - b.order).map(segment => segment.code).join('\n');
};
