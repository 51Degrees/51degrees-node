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

/**
 * @example onPremiseFlowElement.js
 *
 * This example demonstrates the creation of a custom flow element which takes a
 * birth date as evidence and uses it to check a lookup table for a starsign.
 * This lookup table is stored in a JSON file which is registered using the
 * datafile update service. In this case the file has a simple watcher which
 * checks if the file has changed.
 *
 */
const path = require('path');

// Require the filesystem module for datafile reading
const fs = require('fs');

// First require the core Pipeline
const FiftyOnePipelineCore = require(path.resolve(__dirname, '../../fiftyone.pipeline.core'));

// Where to go next, shown at the end of the page.
const FIND_OUT_MORE = `
          <h3>Find out more</h3>
          <ul>
            <li>The Pipeline API: <a href="https://github.com/51Degrees/51degrees-node/tree/main/pipeline">https://github.com/51Degrees/51degrees-node/tree/main/pipeline</a></li>
            <li><a href="https://51degrees.com/documentation/_pipeline_api__examples__custom_element__index.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.engines-examples-onpremiseflowelement.js&utm_term=find-out-more-custom-elements">Flow elements of your own</a></li>
            <li><a href="https://51degrees.com/documentation/_pipeline_api__features__automatic_datafile_updates.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.engines-examples-onpremiseflowelement.js&utm_term=find-out-more-data-file-updates">Data file updates</a></li>
            <li><a href="https://51degrees.com/build-your-own?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.engines-examples-onpremiseflowelement.js&utm_term=find-out-more-build-your-own">Build your own</a></li>
            <li><a href="https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.engines-examples-onpremiseflowelement.js&utm_term=find-out-more-contact">Contact us</a></li>
          </ul>`;

// Next require the engines extension that extends flowElements to support
// functionality such as auto updating datafiles,
// caches and missing property services

// Note that this example is designed to be run from within the
// source repository. If this code has been copied to run standalone
// then you'll need to replace the require below with the commented
// out version below it.
const FiftyOnePipelineEngines = require(path.resolve(__dirname, '..'));
// const FiftyOnePipelineEngines = require("fiftyone.pipeline.engines");

//! [class]
//! [constructor]
// Astrology flowElement
class Astrology extends FiftyOnePipelineEngines.Engine {
  constructor ({ datafile }) {
    super(...arguments);

    // Create a datafile including a filesystem watcher that checks if
    // the datafile has changed. Test by changing the names of the
    // starsigns to see it update
    this.dataFile = new FiftyOnePipelineEngines
      .DataFile(
        {
          flowElement: this,
          path: datafile,
          autoUpdate: false,
          fileSystemWatcher: true
        }
      );

    this.registerDataFile(this.dataFile);

    // datakey used to categorise data coming back from
    // this flowElement in a pipeline
    this.dataKey = 'astrology';

    // A filter (in this case a basic list) stating which evidence the
    // flowElement is interested in, in this case a query string
    this.evidenceKeyFilter = new FiftyOnePipelineCore
      .BasicListEvidenceKeyFilter(['query.dateOfBirth']);

    // Update the datafile
    this.refresh();
  }
  //! [constructor]

  //! [refresh]
  // A function called when the datafile is updated / refreshed. In this
  // case it simply loads the JSON from the file into the engine's memory.
  // The data is in place when it returns. If the file can't be read it
  // throws, and the engine keeps the data it has.
  refresh () {
    const data = JSON.parse(fs.readFileSync(this.dataFile.path, 'utf8'));

    // Parse the datafile to make it more easily readable
    this.data = data.map(function (e) {
      const start = e[1].split('/');
      const end = e[2].split('/');

      return {
        starsign: e[0],
        startMonth: parseInt(start[1]),
        startDate: parseInt(start[0]),
        endMonth: parseInt(end[1]),
        endDate: parseInt(end[0])
      };
    });
  }
  //! [refresh]

  // Internal processing function
  processInternal (flowData) {
    let dateOfBirth = flowData.evidence.get('query.dateOfBirth');

    // Collect data to save back into the flowData under this engine. The
    // star sign is in the data from the start, null until it is known, so
    // the page can ask for a date of birth.

    const result = { starSign: null };

    // Lookup the date of birth using the provided and now parsed datafile

    if (dateOfBirth) {
      dateOfBirth = dateOfBirth.split('-');

      const month = parseInt(dateOfBirth[1]);
      const day = parseInt(dateOfBirth[2]);

      const found = this.data.find(function (date) {
        // Find starsigns in the correct month

        if (date.startMonth === month) {
          if (date.startDate > day) {
            return false;
          } else if (date.endMonth === month && date.endDate <= day) {
            return false;
          } else {
            return true;
          }
        } else if (date.endMonth === month) {
          if (date.endDate < day) {
            return false;
          } else {
            return true;
          }
        } else {
          return false;
        }
      });
      result.starSign = found ? found.starsign : null;
    }

    // Save the data into an extension of the elementData class
    // (in this case a simple dictionary subclass)
    const data = new FiftyOnePipelineCore.ElementDataDictionary({
      flowElement: this, contents: result
    });

    // Set this data on the flowElement
    flowData.setElementData(data);
  }
}
//! [class]

//! [usage]
const astrologyElement = new Astrology(
  { datafile: path.join(__dirname, 'astrology.json') }
);

const http = require('http');

const pipeline = new FiftyOnePipelineCore.PipelineBuilder()
  .add(astrologyElement)
  .build();

const server = http.createServer((req, res) => {
  if (req.url !== '/favicon.ico') {
    // A Flow Data holds the evidence and results of this one request. It
    // must not be used by two threads at once, so each request creates its
    // own, and any value handed to other work is read from it first.
    // Code that shares one Flow Data between tasks is responsible for any
    // locking.
    const flowData = pipeline.createFlowData();
    // Gives the Flow Data's Element Data back to the pools once the
    // response has been sent, after every value it needs has been read.
    // A request whose client goes away first is left to the garbage
    // collector, as its Flow Data may still be processing.
    res.on('finish', () => flowData.dispose());

    // Add any information from the request
    // (headers, cookies and additional client side provided information)
    flowData.evidence.addFromRequest(req);

    flowData.process().then(function () {
      // Output the date of birth form with any results if they exist

      const output = `
  
          <h1>Starsigns</h1>
  
          ${flowData.astrology.starSign
            ? '<p>Your starsign is ' +
              flowData.astrology.starSign + ' </p>'
            : '<p>Add your date of birth to get your starsign</p>'
          }
  
          <form>
            <label for='dateOfBirth'>Date of birth</label>
            <input type='date' name='dateOfBirth' id='dateOfBirth'>
            <input type='submit'>
          </form>
          ${FIND_OUT_MORE}
          `;

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html');
      res.end(output);
    }).catch(function (error) {
      // Processing failed, or the answer couldn't be built.
      console.error(error);
      if (!res.headersSent) {
        res.statusCode = 500;
      }
      res.end();
    });
  } else {
    res.statusCode = 404;
    res.end();
  }
});

const portNum = process.env._51DEGREES_EXAMPLE_HTTP_PORTS || 5151;
console.info('To test this example, browse to http://localhost:' + portNum);
// Only the machine the example runs on, at 127.0.0.1 rather than
// localhost, which can resolve to the IPv6 loopback alone.
server.listen(portNum, '127.0.0.1');
//! [usage]
