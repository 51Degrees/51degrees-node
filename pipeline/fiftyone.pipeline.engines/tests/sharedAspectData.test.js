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

const { FlowElement, AspectPropertyValue } = require('fiftyone.pipeline.core');
const { AspectDataDictionary } = require('..');

// Device detection data is held in AspectData, not the core ElementData the
// shared-write capability was first proven against. A value another flow
// element sets, such as IsCrawler from the agent signature element, must be
// read in place of the engine's own value on this data too, or the write is
// invisible on the data that matters in production.
describe('AspectData honours a shared override', () => {
  test('a value set through setValue is read in place of the engine value',
    () => {
      const flowElement = new FlowElement({ dataKey: 'device' });
      const data = new AspectDataDictionary({
        flowElement,
        contents: { iscrawler: new AspectPropertyValue(null, false) }
      });

      expect(data.get('iscrawler').value).toBe(false);

      data.setValue('IsCrawler', new AspectPropertyValue(null, true));

      const read = data.get('IsCrawler');
      expect(read.hasValue).toBe(true);
      expect(read.value).toBe(true);
      // The name is matched ignoring case, as property names are.
      expect(data.get('iscrawler').value).toBe(true);
    });

  test('without an override the engine value is read as before', () => {
    const flowElement = new FlowElement({ dataKey: 'device' });
    const data = new AspectDataDictionary({
      flowElement,
      contents: { iscrawler: new AspectPropertyValue(null, false) }
    });
    expect(data.get('iscrawler').value).toBe(false);
  });
});
