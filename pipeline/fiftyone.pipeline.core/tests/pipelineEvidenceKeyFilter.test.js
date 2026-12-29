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

// advertize-accepted-evidence.md line 5: "All Flow Elements and Pipelines
// MUST be capable of programmatically describing the Evidence keys that
// they can make use of."

const core = require('fiftyone.pipeline.core');

const element = (dataKey, keys) => new core.FlowElement({
  dataKey,
  evidenceKeyFilter: new core.BasicListEvidenceKeyFilter(keys),
  processInternal: () => {}
});

const build = (...elements) => {
  const builder = new core.PipelineBuilder({ addJavaScriptBuilder: false });
  elements.forEach(e => builder.add(e));
  return builder.build();
};

test('the Pipeline accepts the Evidence any of its elements accepts', () => {
  const filter = build(
    element('one', ['header.user-agent']),
    element('two', ['query.mark'])).evidenceKeyFilter;
  expect(filter.filterEvidenceKey('header.user-agent')).toBe(true);
  expect(filter.filterEvidenceKey('Header.User-Agent')).toBe(true);
  expect(filter.filterEvidenceKey('query.mark')).toBe(true);
  expect(filter.filterEvidenceKey('cookie.other')).toBe(false);
});

test('the Pipeline reads its elements\' filters when asked', () => {
  const later = element('later', []);
  const filter = build(later).evidenceKeyFilter;
  expect(filter.filterEvidenceKey('header.x-later')).toBe(false);
  later.evidenceKeyFilter = new core.BasicListEvidenceKeyFilter(
    ['header.x-later']);
  expect(filter.filterEvidenceKey('header.x-later')).toBe(true);
});

test('Flow Data gives the Evidence its Pipeline accepts', () => {
  const flowData = build(element('one', ['header.user-agent']))
    .createFlowData();
  flowData.evidence.add('header.user-agent', 'a browser');
  flowData.evidence.add('cookie.other', 'not read');
  expect(flowData.getEvidenceDataKey())
    .toEqual({ 'header.user-agent': 'a browser' });
});

describe('the names for Vary the Pipeline gives', () => {
  test('are every element\'s headers, sorted and once each', () => {
    const own = element('own', []);
    own.evidenceKeyFilter = new core.BasicListEvidenceKeyFilter(
      ['header.user-agent'],
      { unlisted: ['header.origin'], unlistedVary: ['header.origin'] });
    const pipeline = build(own, element('two',
      ['Header.User-Agent', 'header.accept', 'query.mark', 'header.']));
    expect(pipeline.getVaryHeaders())
      .toEqual(['accept', 'origin', 'user-agent']);
  });

  test('are none where no element reads a header', () => {
    expect(build(element('one', ['query.mark'])).getVaryHeaders())
      .toEqual([]);
  });

  test('follow a filter that changes, and are a new list each time', () => {
    const later = element('later', []);
    const pipeline = build(later);
    pipeline.getVaryHeaders().push('mine');
    expect(pipeline.getVaryHeaders()).toEqual([]);
    later.evidenceKeyFilter = new core.BasicListEvidenceKeyFilter(
      ['header.x-later']);
    expect(pipeline.getVaryHeaders()).toEqual(['x-later']);
  });
});

describe('keys a filter accepts and does not list', () => {
  const filterOf = (list, options) =>
    new core.BasicListEvidenceKeyFilter(list, options);
  const varyOf = (filter) => {
    const one = element('one', []);
    one.evidenceKeyFilter = filter;
    const sent = {};
    core.Helpers.writeClientSideNotModified(
      { method: 'GET', headers: { 'if-none-match': '*' } },
      { setHeader: (name, value) => { sent[name] = value; }, end: () => {} },
      build(one).createFlowData());
    return sent.Vary;
  };

  test.each([[[]], [['header.listed']]])(
    'are accepted beside the list %j', (list) => {
      const filter = filterOf(list, { unlisted: ['Header.Unlisted'] });
      expect(filter.filterEvidenceKey('header.UNLISTED')).toBe(true);
      expect(filter.filterEvidenceKey('header.other')).toBeUndefined();
      expect(filter.list).toEqual(list);
      expect(varyOf(filter) || '').not.toContain('unlisted');
    });

  test.each([undefined, null, {}, { unlisted: null, unlistedVary: null }])(
    'are none with the options %j', (options) => {
      const filter = filterOf(['header.listed'], options);
      expect(filter.filterEvidenceKey('header.listed')).toBe(true);
      expect(filter.filterEvidenceKey('header.unlisted')).toBeUndefined();
      expect(filter.unlistedVary).toEqual([]);
      expect(varyOf(filter)).toBe('listed');
    });

  test('are in Vary where the filter says so and accepts them', () => {
    const vary = ['header.unlisted', 'header.other'];
    const filter = filterOf(['header.listed'],
      { unlisted: ['header.unlisted'], unlistedVary: vary });
    expect(varyOf(filter)).toBe('listed, unlisted');
    filter.unlistedVary.push('header.more');
    expect(vary).toEqual(['header.unlisted', 'header.other']);
  });

  // The request varyOf sends has none of these headers.
  test('are in Vary where a filter without a list gives them', () => {
    class LanguageFilter extends core.EvidenceKeyFilter {
      filterEvidenceKey (key) {
        return key.toLowerCase().startsWith('header.accept-');
      }
    }
    const filter = new LanguageFilter();
    expect(varyOf(filter)).toBeUndefined();
    filter.unlistedVary = ['header.accept-language', 'query.language'];
    expect(varyOf(filter)).toBe('accept-language');

    class GetterFilter extends LanguageFilter {
      get unlistedVary () {
        return ['header.accept-encoding'];
      }
    }
    expect(varyOf(new GetterFilter())).toBe('accept-encoding');
  });

  test.each([
    ['Origin', 'Origin, listed'], ['Listed, Origin', 'Listed, Origin'],
    ['*', '*'], [undefined, 'listed']
  ])('are added to a Vary of %s', (earlier, expected) => {
    const one = element('one', []);
    one.evidenceKeyFilter = filterOf(['header.listed']);
    let vary = earlier;
    core.Helpers.writeClientSideNotModified(
      { method: 'GET', headers: { 'if-none-match': '*' } },
      {
        getHeader: (name) => name === 'Vary' ? vary : undefined,
        setHeader: (name, value) => { vary = name === 'Vary' ? value : vary; },
        end: () => {}
      },
      build(one).createFlowData());
    expect(vary).toBe(expected);
  });

  test('are the host and protocol for the JavaScript Builder', () => {
    const { evidenceKeyFilter } = new core.JavascriptBuilder({});
    expect(varyOf(evidenceKeyFilter)).toBe('host, protocol');
  });

  test('are none in a filter with no unlistedVary', () => {
    const filter = filterOf(['header.listed']);
    filter.unlistedVary = null;
    expect(varyOf(filter)).toBe('listed');
  });
});
