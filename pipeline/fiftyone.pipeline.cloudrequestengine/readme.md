![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **51Degrees Pipeline Cloud Request Engine**

[Developer Documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=top "developer documentation")

## Introduction

The 51Degrees Pipeline API is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines).

## This package - fiftyone.pipeline.cloudrequestengine

This package uses the `engines` class created by the [`fiftyone.pipeline.engines`](https://github.com/51Degrees/51degrees-node/tree/main/pipeline/fiftyone.pipeline.engines). It makes available:

* A `Cloud Request Engine` which calls the 51Degrees cloud service to fetch properties and metadata about them based on a provided resource key. A resource key with the free properties used by the tests can be created [here](https://51degrees.com/configure/Wkqxf3Bs?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=this-package-fiftyone-pipeline-cloudrequestengine).
* A `Cloud Engine` template which reads data from the Cloud Request Engine.
* A `Derived Cloud Engine` which reads the `derived` product, including
  Human Confidence.

It is used by the cloud versions of the following 51Degrees engines:

- [**fiftyone.devicedetection**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection#readme) - A device detection engine
- [**fiftyone.geolocation**](https://github.com/51Degrees/51degrees-node/tree/main/location#readme) - A geolocation lookup engine

## Credentials

The `Cloud Request Engine` takes a `resourceKey`, a `licenseKey`, or both.

- A `resourceKey` on its own gives the properties the key carries.
- A `licenseKey` may be given beside a `resourceKey`, or on its own.
- `requestedProperties` names the properties wanted, as fully qualified
  names such as `device.ismobile`, in a list or one comma separated string.
  It is required with a `licenseKey` on its own. Beside a `resourceKey` the
  cloud service adds them to the properties the resource key carries.

The engine refuses to build with no key at all, or with a `licenseKey` and
no `resourceKey` or `requestedProperties`, because the cloud service refuses
every request made that way. A license key is sent in the body of each
request and never in a URL.

## Discovery

When it is built, the engine asks the cloud service which Evidence keys it
accepts and which properties the keys in use give, and it is ready to
process once both have answered. If the cloud service cannot be reached
then, the engine logs a warning and asks again when it first processes.
Until discovery has answered, the engine accepts no Evidence and keeps what
is added, so nothing you add is lost. A request's method and scheme are only
added once an element accepts them.

The engine sends `server.request-scheme` and the `Forwarded`, `X-Origin-Proto`,
and `X-Forwarded-Proto` headers only where the Cloud service lists them. They
say how the request reached your server.

A host that starts often, or has to start with no network, can save what
discovery fetched and give it to the next engine, which then makes no
discovery request.

```js
const { CloudRequestEngine } = require('fiftyone.pipeline.cloudrequestengine');

const engine = new CloudRequestEngine({ resourceKey });
await engine.ready();
const saved = engine.getDiscoveryState().toJson();

// Later, with the same keys.
const next = new CloudRequestEngine({ resourceKey, discoveryState: saved });
```

The copy holds the accepted Evidence keys and the accessible properties
answer, which depend only on the keys, so keep one copy for each set of
keys. A configuration file can give it as the `discoveryState` parameter of
the engine, as that JSON. A blank value there is the option unset.

## Human Confidence

Human Confidence says how confident the cloud service is that a person is
using the browser. Add a `DerivedCloudEngine` after the
`CloudRequestEngine`, and read two Properties from the `derived` Element
Data.

| Property | Values |
|----------|--------|
| `humanconfidence` | `High`, `Medium` or `Low` |
| `humanconfidencesource` | `Active` or `Passive` |

Where the keys in use do not carry a Property, it has no value, and its
`noValueMessage` says why.

In the page, the cloud service always gives HumanConfidence as a sealed
result that the page can't read, whether the source is `Active` or
`Passive`. The engine redeems it in its normal call to the cloud service.
Your code never redeems it and only reads the two Properties.

1. For each page you serve, call `newHumanConfidencePage()` on the
   `CloudRequestEngine`. It gives a `page` id and a `script` address. The
   engine makes a new transaction for the page and keeps it on the server.
   The script address carries the transaction to the cloud service, which
   binds the page's sealed result to it.
2. Load the 51Degrees client script in the page from `script`, and put the
   `page` id in the page.
3. When the script completes, the page always sends `humanconfidence` to
   your server as the `humanconfidence` parameter, and the page id as the
   `humanconfidencepage` parameter. It never reads `humanconfidencesource`
   to decide. Add them to the Flow Data as the Evidence
   `query.humanconfidence` and `query.humanconfidencepage`.
4. Process the Flow Data and read the two Properties.

The page code for step 3 is these lines, with `PAGE` the page id.

```js
fod.complete(function (data) {
  var form = new URLSearchParams();
  form.set('humanconfidence', data.derived.humanconfidence || '');
  form.set('humanconfidencepage', PAGE);
  fetch('/humanconfidence', { method: 'POST', body: form });
});
```

The engine needs a `licenseKey` to redeem, and a `resourceKey` for the
page. The License Key comes from the engine's settings only, never from
Evidence, and the page never sees it. A sealed result redeems once, within
10 seconds, with the transaction kept for its page. The call that redeems
uses the transaction up, so it is never used twice. The engine keeps
transactions in memory, so a server with several instances sends a page's
requests to the instance that started it.

Where a sealed result is redeemed, both Properties are as the cloud service
gives them, `humanconfidencesource` being `Passive` or `Active` as the
sealed result carries it. The engine never sets either source itself.

Where a sealed result is not redeemed, `humanconfidence` is `Medium` and
`humanconfidencesource` has no value. Its `noValueMessage` says why. That
happens when the engine has no License Key, when the request names no page
the engine started, when the page's transaction was used before or has
expired, when the call fails, when its errors say the credential doesn't
cover HumanConfidence, and when the response gives no `High`, `Medium` or
`Low`, or no `Passive` or `Active`. Where the cloud service gives the source
as null, the message is the cloud service's own reason, which names the
redemption's status. In the first three cases the engine does not send the
sealed result. The engine sends
the sealed result only from `query.humanconfidence`, never from a header,
a cookie or any other Evidence. A failed call is recorded once
as the `CloudRequestEngine`'s error, and reading either Property never
throws for it.

A request with a value named `humanconfidence`, `transaction`, or `challenge`,
under any prefix, is not cached. It is neither served from the engine's cache nor
stored in it. The same goes for a request with the page id of a transaction the
engine keeps. The sealed result, the transaction, and the whole License Key are
left out of each log entry and error message the engine writes. A
`transaction` or `challenge` the request came with is left out too. A null reason
leaves out the same values, whether the call sent them or not. Where the request
has a sealed result, a `transaction`, or a `challenge`, the value of any License
Key parameter in a null reason, such as `license=`, is left out too.

All of these values are also left out of the log entry about any other element's
error. Where the Pipeline has more than one `CloudRequestEngine`, the License Key
of each, and the transaction each keeps for the request's page, are left out of
that entry, and of every error and warning an engine writes about its call.

They are also left out of the message and the stack, where those can be set, of an
error that a request client of your own throws before it returns its promise. That
error is changed in place, and stays the same object. Where your client's promise
rejects, you get an error the engine writes.

The value of any License Key parameter, such as `license=`, is left out of all of
these log entries and errors too, whether or not it is the engine's License Key.

The Flow Data records a copy of an `Error`, a plain object, or an array with the
value of a License Key parameter in it, and of an `Error` or a plain object with
one of these values in a message or a stack that can't be set. They are left out
of the copy's message and stack. Otherwise the Flow Data records the error itself.

In a Pipeline with a `DerivedCloudEngine` and no `CloudRequestEngine`, each
sealed result, `transaction`, and `challenge` in the Evidence is left out of the
log entry about any element's error, and of the message and stack of such a copy.
So is the value of any License Key parameter.

The JavaScript Builder
leaves `query.humanconfidence` and `query.humanconfidencepage` out of its
script.

The `DerivedCloudEngine` gives its Element Data under `derived`, as the
`DerivedPropertyElement` does, so a Pipeline holds one or the other. In a
Pipeline that uses the cloud, the cloud service gives HumanConfidence. The
`DerivedPropertyElement` can't redeem a sealed result, so on a request that
carries one it gives `Medium` and no source.

A `DerivedCloudEngine` can also go in a Pipeline with no
`CloudRequestEngine`, such as an on-premise one. Nothing is redeemed there.
A request that carries a sealed result gives `Medium` and no source, with
no error and no request, and a `noValueMessage` saying nothing in the
Pipeline redeems the sealed result. Any other request gives both
Properties with no value, and the `noValueMessage` says the Pipeline has no
Cloud Request Engine. To get the redeemed value, add the
`CloudRequestEngine` before it.

Naming HumanConfidence delays the client script's complete handlers by the
time the browser tests take and one more request. A page can read the
first response's Properties sooner through its change handlers.

The browser tests are the JavaScript Properties of the `browserderived`
Element. They need a `BrowserDerivedCloudEngine` after the
`CloudRequestEngine`. The device detection cloud pipeline builders add one
for you. If you build the Pipeline another way, add one there yourself.
With the engine in place, the client script your server serves runs the
tests.

Where a page sets a Content Security Policy, the browser tests need these.

| Directive | Must allow |
|-----------|------------|
| `script-src` | The cloud service's host, and `'unsafe-eval'` |
| `connect-src` | The cloud service's host |
| `worker-src` | `blob:` |

A page whose policy blocks any of these runs no browser tests, and its
source stays `Passive`. The
[Human Confidence web example](examples/human-confidence-web/server.js)
shows the whole flow. Its server reads a passive level through the same
Pipeline, and only with a License Key, as a call with the Resource Key
alone gets a sealed result. The server decides what it would do for the
level and logs it, and the page gets neither. It would serve the page for
`High`, send `Medium` to a challenge, and send `Low` to a page about
licensing the data. After the browser tests, an empty sealed result, a
missing page id, and any answer that is not a level count as `Medium`. The
passive step has no action where there is no level. The server gives the cloud
the IP address of the connection, and supplies the JA4 and HTTP/2
settings itself where it measures them.

Two more examples gate a retailer's product pages and price API without
this package, calling the cloud over HTTPS from Node.js alone. They are
the server code on the Human Confidence cloud guide.

- The [Human Confidence gate](examples/human-confidence-gate/server.js)
  sends an unchecked session a holding page, which loads the client script
  with a random transaction kept in the session. Its server redeems the
  sealed result at `hc/redeem` with the License Key, and keeps the level
  for 30 minutes. A cloud that can't be reached in 2 seconds gives Medium.
  With `_51DEGREES_GA4_MEASUREMENT_ID` and `_51DEGREES_GA4_API_SECRET` set,
  the holding page sends its GA4 client ID and session ID with the sealed
  value, and the server sends the level to GA4 as `derived_humanconfidence`
  on the page's `fod` event, through the Measurement Protocol.
- The [Human Confidence JA4 gate](examples/human-confidence-ja4-gate/server.js)
  is for a host whose TLS terminator reports the visitor's JA4 and HTTP/2
  settings. It has no holding page, and sends those with the visitor's
  headers and IP address to the cloud's `json` call.

## When the request fails

The error is in `flowData.errors` under `cloud`. A cloud engine such as `device`
then has no Element Data, and reading it throws an error that says the cloud
request failed. `flowData.tryGet('device')` gives `undefined`.

If it was discovery that failed, the same error is under each cloud engine's own
key too, such as `flowData.errors.device`. That copy is deprecated, so read
`flowData.errors.cloud`.

## Installation

```
npm install fiftyone.pipeline.cloudrequestengine
```

## Tests

To run tests you will need to install the `jest` library.

```
npm install jest --global
```

Then, navigate to the module directory and execute:

```
npm test
```

The integration tests read the resource key from the
`_51DEGREES_RESOURCE_KEY_BESPOKE` environment variable.

The Human Confidence web example's live tests, whose files end
`.staging.integration.test.js`, call the staging cloud service instead,
because the production cloud does not serve HumanConfidenceSource yet. They
read the API base from `CLOUD_STAGING_ENDPOINT`, the Bespoke key from
`RESOURCE_KEY_BESPOKE_STAGING` and the Basic key from
`_51DEGREES_RESOURCE_KEY_BASIC`. The first two are CI-only names, set by the
Cloud Human Confidence workflow, so `npm run integration-test` at the
repository root leaves these tests out.

## Pointing the engine at another host

The engine calls `https://cloud.51degrees.com/api/v4/` unless the `baseURL`
option is given or the `_51DEGREES_CLOUD_ENDPOINT` environment variable is set,
in which case that value is the API base including the `/api/v4/` segment (a
missing trailing slash is added). Every engine and example built on this
package, in this repository and in the device detection and geolocation
packages, inherits that choice, so setting the variable once points all of
them at the same place.

A host other than `cloud.51degrees.com` would be used to (a) use an on
premise web server, or (b) use a privately hosted version of the 51Degrees
cloud for performance reasons. This is the private hosting option of the
51Degrees cloud service. Both run the same service, so an example works
unchanged.

```bash
_51DEGREES_CLOUD_ENDPOINT=https://cloud.example.com/api/v4/ _51DEGREES_RESOURCE_KEY=<resource key> node yourExample.js
```

No call to the cloud service follows a redirect, whatever key it carries.
A redirect is a failure whose error names the endpoint and the status code,
so point the engine at the address that answers, not one that redirects.

## Find out more

- [Build your own](https://51degrees.com/build-your-own?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=find-out-more-build-your-own)
- [Pipeline API documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=find-out-more-documentation)
- [Pipeline API examples](https://51degrees.com/documentation/_pipeline_api__examples__index.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=find-out-more-examples)
- [Cloud service documentation](https://51degrees.com/documentation/_services__cloud__index.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine&utm_term=find-out-more-cloud-service)
- https://github.com/51Degrees/51degrees-node
