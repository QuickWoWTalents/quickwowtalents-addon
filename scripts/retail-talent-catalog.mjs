// Both immutable Raidbots talents.json files have this SHA-256 across all 40 specs.
// Keep the recommendation catalog and its original eligibility evidence intact.
const TALENTS_SHA256 = '53bb1b612f140b666d66b75314db501bb1fa31923b66ad3f3cb02edbc5f3a07c';
const COMPATIBLE_CATALOG = Object.freeze({
  clientInterface: 120107,
  wowBuild: '12.1.7.71319',
  contentHash: '2cb3d3cec1192e9af7d1f6730dac06c7',
  talentsSha256: TALENTS_SHA256,
});

export function compatibleTalentCatalog(catalog) {
  if (catalog?.source !== 'raidbots' || catalog.environment !== 'live'
    || catalog.wowBuild !== '12.1.5.70391' || catalog.contentHash !== 'f02a0a3a2a62e92685f29b00835a249f'
    || catalog.talentDataProvenance?.digestFormat !== 'utf8-source-sha256'
    || catalog.talentDataProvenance.sourceSha256 !== TALENTS_SHA256) {
    return null;
  }
  return COMPATIBLE_CATALOG;
}
