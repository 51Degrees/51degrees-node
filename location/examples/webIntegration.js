/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2027 51 Degrees Mobile Experts Limited, Davidson House,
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
@example webIntegration.js

@include{doc} example-web-integration-location.txt

This example is available in full on [GitHub](https://github.com/51Degrees/51degrees-node/blob/main/location/examples/webIntegration.js).

@include{doc} example-require-resourcekey.txt
 */

const FiftyOneDegreesLocation = require('fiftyone.geolocation');

// The helpers the location examples share.
const ExampleUtils = require('./exampleUtils');

// The properties shown that only a paid Resource Key returns. Country and
// JavaScript are in a free key, so they are not here.
const PAID_PROPERTIES = ['State', 'County', 'Town', 'Road'];

// Where to ask for a paid Resource Key, tagged with this example.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=paid-properties';

// Where to create a new Resource Key that includes the paid properties,
// because a Resource Key's properties cannot be changed after it is created.
const CONFIGURE_US = 'https://51degrees.com/configure/?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=paid-resource-key';

// Where to go next, shown at the end of the page.
const FIND_OUT_MORE_HTML = `
<h3>Find out more</h3>
<ul>
    <li>This API: <a href="https://github.com/51Degrees/51degrees-node/tree/main/location">https://github.com/51Degrees/51degrees-node/tree/main/location</a></li>
    <li>The Pipeline API: <a href="https://github.com/51Degrees/51degrees-node/tree/main/pipeline">https://github.com/51Degrees/51degrees-node/tree/main/pipeline</a></li>
    <li><a href="https://51degrees.com/documentation/_reverse_geocoding__quickstart.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-documentation">Reverse geocoding documentation</a></li>
    <li><a href="https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-resource-keys">Resource keys</a></li>
    <li><a href="https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-pricing">Pricing</a></li>
    <li><a href="https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-contact">Contact us</a></li>
</ul>`;

// The same links, printed when the example stops early for want of a
// resource key.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThis API: https://github.com/51Degrees/51degrees-node/tree/main/location',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tReverse geocoding documentation: https://51degrees.com/documentation/_reverse_geocoding__quickstart.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-documentation',
  '\tResource keys: https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-resource-keys',
  '\tPricing: https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-pricing',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=find-out-more-contact'
].join('\n');

// Obtain a resource key with the properties required to test this
// example for free: https://51degrees.com/configure/v399y42f?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=top
// The properties used in this example are Country and JavaScript, which a
// free Resource Key includes, and State, County, Town and Road, which need a
// paid Resource Key.
const myResourceKey = process.env._51DEGREES_RESOURCE_KEY ||
  '!!YOUR_RESOURCE_KEY!!';
// We need 'server' to be defined here so that, when this example
// is executed as part of a unit test, the server can be closed
// once the test is complete.
let server;

if (myResourceKey.substring(0, 2) === '!!') {
  console.log('You need to create a resource key at ' +
        'https://51degrees.com/configure?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=resource-key-required and set the environment variable _51DEGREES_RESOURCE_KEY to it, or paste it into the code, ' +
        'replacing !!YOUR_RESOURCE_KEY!!');
  console.log(FIND_OUT_MORE);
} else {
  // Create a new pipeline and set the config.
  // You need to create a resource key at https://51degrees.com/configure?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=examples-webintegration.js&utm_term=top
  // and paste it into the code.
  // The JavaScriptBuilderSettings allow you to provide an endpoint
  // which will be requested by the client side JavaScript.
  // This should return the contents of the JSONBundler element which
  // is automatically added to the Pipeline.
  const pipeline = new FiftyOneDegreesLocation.GeoLocationPipelineBuilder({
    resourceKey: myResourceKey,
    javascriptBuilderSettings: {
      endPoint: '/json'
    }
  }).build();

  // Logging of errors and other messages.
  // Valid logs types are info, debug, warn, error
  pipeline.on('error', console.error);

  const http = require('http');
  const core = require('fiftyone.pipeline.core');

  server = http.createServer((req, res) => {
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

    // A matching If-None-Match on the JSON endpoint gets its 304 without
    // processing.
    if (req.url.startsWith('/json') &&
      core.Helpers.writeClientSideNotModified(req, res, flowData)) {
      return;
    }

    flowData.process().then(function () {
      if (req.url.startsWith('/json')) {
        // Return the json to the client, with the caching headers.
        core.Helpers.writeClientSideResponse(req, res, flowData,
          'application/json', JSON.stringify(flowData.jsonbundler.json));
      } else {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html');

        let output = '';

        const data = flowData.location;
        console.log(data);

        // The paid properties shown that the Resource Key in use does not
        // include. The page says so, and how to get them.
        const missing = ExampleUtils.getMissingPaidProperties(
          pipeline, 'location', PAID_PROPERTIES);
        const note = ExampleUtils.getPaidKeyNoteText(
          ExampleUtils.needsProKey(missing));
        const paidNote = missing.length > 0
          ? `<p>
        ${note.create}
        <a href="${CONFIGURE_US}">${CONFIGURE_US}</a>
    </p>
    <p>
        ${note.contact}
        <a href="${CONTACT_US}">${CONTACT_US}</a>
    </p>
    `
          : '';
        // Print results of client side processing to the page.
        output += `<h2>Example</h2>

<div id="content">
    <p>
        The following values are determined sever-side on the first request.
        As the server has no location information to work from, these 
        values will all be unknown:
    </p>
    <dl>
        <dt><strong>Country</strong></dt>
        <dv>` + (data && data.country && data.country.hasValue
            ? data.country.value
            : ('Unknown (' + (data && data.country ? data.country.noValueMessage : 'no data') + ')')) + `</dv>
        <dt><strong>State</strong></dt>
        <dv>` + (data && data.state && data.state.hasValue
            ? data.state.value
            : ('Unknown (' + (data && data.state ? data.state.noValueMessage : 'no data') + ')')) + `</dv>          
        <dt><strong>County</strong></dt>
        <dv>` + (data && data.county && data.county.hasValue
            ? data.county.value
            : ('Unknown (' + (data && data.county ? data.county.noValueMessage : 'no data') + ')')) + `</dv>
        <dt><strong>Town/City</strong></dt>
        <dv>` + (data && data.town && data.town.hasValue
            ? data.town.value
            : ('Unknown (' + (data && data.town ? data.town.noValueMessage : 'no data') + ')')) + `</dv>
        <dt><strong>Road</strong></dt>
        <dv>` + ExampleUtils.describeValue(data, 'road') + `</dv>
    </dl>
    ` + paidNote + `<p>
        When the button below is clicked, JavaScript running on the client-side 
        will be used to obtain additional evidence (i.e. the location information 
        from the device). If no additional information appears then it may 
        indicate an external problem such as JavaScript being disabled in 
        your browser.
    </p>
    <p>
        Note that the accuracy of the information is dependent on the accuracy 
        of the location data returned by your device. Any device that lacks GPS 
        is likely to return a highly inaccurate result. Among devices with GPS, 
        some have a significantly lower margin of error than others.
    </p>
    <button type="button" onclick="buttonClicked()">Use my location</button>
</div>

<script>
    buttonClicked = function () {
        // This function will fire when the JSON data object is updated
        // with information from the server.
        // The sequence is:
        // 1. Response contains JavaScript property 'JavaScript'. This is not executed immediately on the client as it will prompt the user to allow access to location.
        // 2. When the button is clicked, the fod.complete function is called, passing 'location' as the second parameter. This lets the code know that we want to execute
        // any JavaScript needed to obtain the location data that is needed to determine the user's postal address details.
        // 3. The execution of the location JavaScript triggers a background callback to the webserver that includes the new evidence (i.e. lat/lon).
        // 4. The web server responds with new JSON data that contains the updated property values based on the new evidence.
        // 5. The JavaScript integrates the new JSON data and fires the 'complete' callback function below, which then displays the results.
        fod.complete(function (data) {
            let fieldValues = [];
            if (data.location) {
                fieldValues.push(["Country", data.location.country]);
                fieldValues.push(["State", data.location.state]);
                fieldValues.push(["County", data.location.county]);
                fieldValues.push(["Town/City", data.location.town]);
                fieldValues.push(["Road", data.location.road]);
            }
            else {
                fieldValue.push(["Location data is empty. This probably means that something has gone wrong with the JavaScript evaluation.", ""])
            }
            displayValues(fieldValues);
        }, 'location');
    }

    function displayValues(fieldValues) {
        var list = document.createElement("dl");
        fieldValues.forEach(function (entry) {
            var name = document.createElement("dt");
            var value = document.createElement('dv');
            var bold = document.createElement('strong');
            var fieldname = document.createTextNode(entry[0]);
            var fieldvalue = document.createTextNode(entry[1]);
            bold.appendChild(fieldname);
            name.appendChild(bold);
            value.appendChild(fieldvalue);
            list.appendChild(name);
            list.appendChild(value);
        });

        var element = document.getElementById("content");
        element.appendChild(list);
    }
</script>`;

        // Where to go next.
        output += FIND_OUT_MORE_HTML;

        // Get JavaScript to put inside the page to gather extra evidence
        const js = `<script>${flowData.javascriptbuilder.javascript}</script>`;

        res.end(js + output);
      }
    }).catch(function (error) {
      // Processing failed, or the answer couldn't be built.
      console.error(error);
      if (!res.headersSent) {
        res.statusCode = 500;
      }
      res.end();
    });
  });

  // The port is 5151 unless _51DEGREES_EXAMPLE_HTTP_PORTS gives another.
  const port = Number(process.env._51DEGREES_EXAMPLE_HTTP_PORTS || 5151);
  // Only the machine the example runs on, at 127.0.0.1 rather than
  // localhost, which can resolve to the IPv6 loopback alone.
  server.listen(port, '127.0.0.1');
  console.log('Server listening on port: ' + port);
}
