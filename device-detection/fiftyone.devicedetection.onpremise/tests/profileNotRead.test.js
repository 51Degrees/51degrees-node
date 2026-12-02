/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2026 51 Degrees Mobile Experts Limited, Davidson House,
 * Forbury Square, Reading, Berkshire, United Kingdom RG1 3EU.
 *
 * This Original Work is licensed under the European Union Public Licence
 * (EUPL) v.1.2 and is subject to its terms as set out below.
 *
 * If a copy of the EUPL was not distributed with this file, You can obtain
 * one at https://opensource.org/licenses/EUPL-1.2.
 *
 * The 'Compatible Licences' set out in the Appendix to the EUPL (as may be
 * amended by the European Commission) shall be deemed incompatible for
 * the purposes of the Work and the provisions of the compatibility
 * clause in Article 5 of the EUPL shall not apply.
 *
 * If using the Work as, or as part of, a network application, by
 * including the attribution notice(s) required under Article 5 of the EUPL
 * in the end user terms of the application under an appropriate heading,
 * such notice(s) shall fulfill the requirements of that article.
 * ********************************************************************* */

// The native profiles collection gives null for a profile it could not
// load, such as when every entry of its cache is in use. The engine's
// profiles() stops with an error naming the profile, and never gives the
// null to the native metadata, which reads it.

const DeviceDetectionOnPremise = require('../deviceDetectionOnPremise');

/**
 * Native metadata over the profiles given, recording each profile passed to
 * getComponentForProfile.
 *
 * @param {Array<object|null>} profiles the profiles by index.
 * @returns {object} the engine and the profiles given to the metadata.
 */
function nativeEngine (profiles) {
  const given = [];
  const metadata = {
    getProfiles: () => ({
      getSize: () => profiles.length,
      getByIndex: (index) => profiles[index]
    }),
    getComponentForProfile: (profile) => {
      given.push(profile);
      return { getName: () => 'Hardware' };
    },
    getPropertiesForComponent: () => ({ getSize: () => 0 })
  };
  return { engine: { getMetaData: () => metadata }, given };
}

/**
 * A native profile with the id given.
 *
 * @param {number} id the profile id.
 * @returns {object} the profile.
 */
function nativeProfile (id) {
  return { getProfileId: () => id };
}

describe('profiles', () => {
  test('a profile the native collection could not load stops the walk', () => {
    const { engine, given } = nativeEngine(
      [nativeProfile(1), null, nativeProfile(3)]);
    const walk = DeviceDetectionOnPremise.prototype.profiles.call({ engine });
    expect(walk.next().value.profileId).toBe(1);
    expect(() => walk.next()).toThrow(
      /The profile at index 1 could not be read/);
    expect(given).toHaveLength(1);
    expect(given).not.toContain(null);
  });

  test('every profile the native collection loads is given', () => {
    const { engine, given } = nativeEngine(
      [nativeProfile(1), nativeProfile(2)]);
    const ids = [...DeviceDetectionOnPremise.prototype.profiles.call({ engine })]
      .map((profile) => profile.profileId);
    expect(ids).toEqual([1, 2]);
    expect(given).toHaveLength(2);
  });
});
