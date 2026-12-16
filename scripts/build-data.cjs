/**
 * Generates the static geographic datasets used by the app.
 *   - src/data/generated/countries.json  country metadata (ISO, names, continent, sovereignty class)
 *   - public/data/world-50m.json         Natural Earth 1:50m borders (TopoJSON) tagged with ISO alpha-2 codes
 *   - public/data/cities.tsv             GeoNames cities with population >= 5,000 (real coordinates)
 * Sources: world-atlas (Natural Earth), world-countries (mledoze), all-the-cities (GeoNames, CC-BY 4.0).
 * Run: npm run data
 */
const fs = require('fs');
const path = require('path');
const countries = require('world-countries');
const topo = JSON.parse(JSON.stringify(require('world-atlas/countries-50m.json')));
const cities = require('all-the-cities');

const root = path.join(__dirname, '..');

function continentOf(c) {
  const { region, subregion } = c;
  if (region === 'Antarctic') return 'Antarctica';
  if (region === 'Americas') return subregion === 'South America' ? 'South America' : 'North America';
  return region; // Europe, Asia, Africa, Oceania
}
const OBSERVERS = new Set(['VA', 'PS']);
const PARTIAL = new Set(['XK', 'TW']);
function classOf(c) {
  if (OBSERVERS.has(c.cca2)) return 'observer';
  if (PARTIAL.has(c.cca2)) return 'partial';
  if (c.unMember) return 'un';
  return 'territory';
}

const out = countries
  .map((c) => ({
    code: c.cca2,
    ccn3: c.ccn3 || '',
    cca3: c.cca3,
    name: c.name.common,
    official: c.name.official,
    continent: continentOf(c),
    subregion: c.subregion || '',
    kind: classOf(c),
    flag: c.flag,
    capital: (c.capital || [])[0] || '',
    lat: c.latlng[0],
    lon: c.latlng[1],
    area: c.area,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const check = out.filter((c) => c.kind === 'un').length;
if (check !== 193) throw new Error('Expected 193 UN members, got ' + check);
fs.writeFileSync(path.join(root, 'src/data/generated/countries.json'), JSON.stringify(out));

// Tag topology geometries with ISO alpha-2
const byNum = new Map(out.filter((c) => c.ccn3).map((c) => [c.ccn3, c.code]));
const byName = { Kosovo: 'XK', 'N. Cyprus': 'CY', Somaliland: 'SO', 'Indian Ocean Ter.': 'CX' };
let untagged = [];
for (const g of topo.objects.countries.geometries) {
  const code = byNum.get(g.id) || byName[g.properties.name] || null;
  if (!code) untagged.push(g.properties.name);
  g.properties = { code, name: g.properties.name };
}
fs.writeFileSync(path.join(root, 'public/data/world-50m.json'), JSON.stringify(topo));

// Cities: id, name, altName, country, lat, lon, population
const rows = cities
  .filter((c) => c.population >= 5000)
  .sort((a, b) => b.population - a.population)
  .map((c) => [c.cityId, c.name, c.altName || '', c.country, c.loc.coordinates[1].toFixed(4), c.loc.coordinates[0].toFixed(4), c.population].join('\t'));
fs.writeFileSync(path.join(root, 'public/data/cities.tsv'), rows.join('\n'));

console.log(`countries: ${out.length} (UN ${check}), cities: ${rows.length}, untagged polygons: ${untagged.join(', ') || 'none'}`);
