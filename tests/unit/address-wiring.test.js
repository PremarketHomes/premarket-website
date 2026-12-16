import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// The create and edit pages use the shared AddressField for every role, and the edit page saves a changed address
// through the audited server route; other edits never carry the address or coordinates.
const read = (p) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
const add = read('src/app/dashboard/add/page.js');
const edit = read('src/app/dashboard/edit/[id]/page.js');

describe('create campaign (agent, BSO, office admin; own, managed and promo paths)', () => {
  it('uses AddressField and accepts a manually entered address', () => {
    expect(add).toContain('<AddressField mapsLoaded={mapsLoaded} value={addressInfo} onChange={handleAddressChange}');
    expect(add).toContain('or enter it manually');
    expect(add).not.toContain('Please select a valid address from suggestions.');
    expect(add).not.toMatch(/const handlePlaceChanged/);
  });
  it('blocks the next step until a conflict is confirmed', () => {
    expect(add).toContain('addressInfo.needsConfirmation');
    expect(add).toContain('Please confirm which address is correct.');
  });
  it('sends the structured parts on all four creation paths (client, managed, promo, sponsored event)', () => {
    // checked against the campaign's explicitly chosen country (Australia unless New Zealand was chosen)
    expect((add.match(/\.\.\.addressPayload\(addressInfo, country\)/g) || []).length).toBe(4);
    expect((add.match(/\.\.\.campaignCountryFields\(country\)/g) || []).length).toBe(4);
  });
  it('imported listings keep their unit before the street number', () => {
    expect((add.match(/importedStreet\(listing\)/g) || []).length).toBe(2);
  });
});

describe('edit campaign (owner, managing BSO, office admin, team manager)', () => {
  it('uses AddressField with the saved address as the coordinates baseline', () => {
    // plus the campaign's own stored country (Australia when absent)
    expect(edit).toContain('<AddressField mapsLoaded={mapsLoaded} value={addressInfo} onChange={handleAddressChange} idPrefix="edit-address" original={originalAddress} country={country} key={country} />');
    expect(edit).toContain('setCountry(countryOf(p));');
    expect(edit).not.toContain('Please select a valid address from suggestions.');
  });
  it('a changed address goes through /api/properties/{id}/address first, on both save paths', () => {
    expect(edit).toContain('`/api/properties/${propertyId}/address`');
    const owner = edit.slice(edit.indexOf('const handleSubmit = async'), edit.indexOf('const submitAsManager'));
    const manager = edit.slice(edit.indexOf('const submitAsManager'), edit.indexOf('if (authLoading || pageLoading)'));
    expect(owner.indexOf('await saveAddressIfChanged()')).toBeGreaterThan(-1);
    expect(owner.indexOf('await saveAddressIfChanged()')).toBeLessThan(owner.indexOf('updateDoc('));
    expect(manager.indexOf('await saveAddressIfChanged()')).toBeGreaterThan(-1);
    expect(manager.indexOf('await saveAddressIfChanged()')).toBeLessThan(manager.indexOf('managed/details'));
  });
  it('other edits never carry the address or coordinates (so they can’t change or clear them)', () => {
    const owner = edit.slice(edit.indexOf('const updateData = {'), edit.indexOf('await updateDoc('));
    expect(owner).not.toMatch(/\bformattedAddress\b|\blocation\b|^\s*address,/m);
    const manager = edit.slice(edit.indexOf('managed/details'), edit.indexOf("if (!res.ok) throw new Error(out.error || 'The changes could not be saved.')"));
    expect(manager).not.toMatch(/\bformattedAddress\b|\blocation\b|\baddress,/);
  });
  it('an unchanged address sends nothing', () => {
    expect(edit).toContain('if (!addressInfo.valid || addressInfo.formattedAddress === savedAddress.current) return;');
  });
});
