const fs = require('fs');
const path = require('path');

describe('unit equipment details', () => {
    const unitsSource = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/units.js'), 'utf8');
    const cssSource = fs.readFileSync(path.join(__dirname, '../dist/property-management/css/property-management.css'), 'utf8');

    test('unit details renders every equipment field', () => {
        [
            'Category', 'Name', 'Brand', 'Model', 'Serial number', 'Fuel / power',
            'Capacity / size', 'Location', 'Manufactured year', 'Installed date',
            'Warranty expires', 'Last service', 'Next service', 'Service provider',
            'Estimated replacement cost', 'Condition', 'Notes'
        ].forEach(label => expect(unitsSource).toContain(label));
    });

    test('equipment details use a dedicated responsive card layout', () => {
        expect(unitsSource).toContain('equipment-detail-card');
        expect(cssSource).toContain('.unit-details-modal .equipment-detail-card');
        expect(cssSource).toContain('.unit-details-modal .equipment-detail-grid');
        expect(cssSource).toContain('@media (max-width: 700px)');
    });
});
