![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **51Degrees Pipeline Core**

[Developer Documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.core&utm_term=top "developer documentation")

## Introduction
The 51Degrees Pipeline API is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines) 

## This package - fiftyone.pipeline.core

This package definds the essential components of the Pipeline API such as `flow elements`, `flow data` and `evidence`. It also packages together JavaScript served by a pipeline and allows for client side requests for additional data populated by evidence from the client side.

It can be used on its own or with the following additional packages.

- [**fiftyone.pipeline.engines**](https://github.com/51Degrees/51degrees-node/tree/main/pipeline/fiftyone.pipeline.engines) - Adds a specialized type of flow element called an engine which allows for additional features including an auto-updating data file for properties, a service called when a requested property is missing and a caching system.

Engines created by 51Degrees including:

- [**fiftyone.devicedetection**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection#readme) - A device detection engine
- [**fiftyone.geolocation**](https://github.com/51Degrees/51degrees-node/tree/main/location#readme) - A geolocation lookup engine

Make use of the above along with the following additional packages:

- [**fiftyone.pipeline.engines.fiftyone**](https://github.com/51Degrees/51degrees-node/tree/main/pipeline/fiftyone.pipeline.engines.fiftyone) - Functionality specific to 51Degrees engines.
- [**fiftyone.pipeline.cloudrequestengine**](https://github.com/51Degrees/51degrees-node/tree/main/pipeline/fiftyone.pipeline.cloudrequestengine) - An engine used to make requests to the 51Degrees cloud service.

## Installation

```
npm install fiftyone.pipeline.core
```

## Examples

Examples can be found in the `examples/` folder. See below for a list of examples.

| Example                                | Description |
|----------------------------------------|-------------|
| [simpleEvidenceFlowElement.js](https://github.com/51Degrees/51degrees-node/blob/main/pipeline/fiftyone.pipeline.core/examples/customFlowElements/simpleEvidenceFlowElement.js)                   |  Demonstrates how to create a custom flow element that takes some evidence (birthdate) and returns something related to that evidence (star sign). |
| [clientSideEvidenceFlowElement.js](https://github.com/51Degrees/51degrees-node/blob/main/pipeline/fiftyone.pipeline.core/examples/customFlowElements/clientSideEvidenceFlowElement.js)                 | Demonstrates how to modify the flow element from the 'simple evidence' example to gather evidence from code running on the client device (i.e. JavaScript). |

## Flow Data and threads

A Flow Data holds the Evidence and the results of one request. It must not be used by two threads at once, so create one for each request, process it once, and do not keep it after the request ends or share it with another request. Node.js runs JavaScript on one thread, but the asynchronous work of many requests takes turns on that thread, and worker threads run beside it. A caller that shares a Flow Data between such tasks or threads is responsible for any locking. So read the values you need from a Flow Data into your own variables before you hand them to a worker thread, a timer or any other work that can outlive the request, and pass those values rather than the Flow Data or its Element Data.

```js
const server = http.createServer(async (req, res) => {
  // A Flow Data must not be used by two threads at once, so each request
  // creates its own.
  const flowData = pipeline.createFlowData();
  try {
    await flowData.evidence.addFromRequestAsync(req);
    await flowData.process();

    // A value handed to other work is read from the Flow Data first.
    const hardwareVendor = flowData.device.hardwarevendor;
    const vendor = hardwareVendor.hasValue ? hardwareVendor.value : 'Unknown';
    setImmediate(() => recordVisit(vendor));

    res.end(vendor);
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.end();
  }
});
```

The parallel groups a Pipeline runs are the one case where several tasks use a Flow Data at once. Each member of a group writes only its own Element Data, and the Pipeline adds the errors a member throws once every member has finished. Every web example creates its Flow Data for each request, as the comment above `pipeline.createFlowData()` in each one says.

## Reusing Element Data

Each Flow Element can reuse its Element Data through a bounded pool rather than make new Element Data for every request. Call `flowData.dispose()` once you have finished with a Flow Data, such as when the response to its request has been sent, and its Element Data goes back to the pools it came from. Each web example does this with `res.on('finish', () => flowData.dispose())` straight after it creates the Flow Data for a request. The finish event comes once the whole response has been sent, after every value has been read. Dispose on the close event instead and a client that goes away while its Flow Data is still processing gets its Element Data given back as processing finishes, before your code reads it. Element Data a cache holds stays with the cache, because the cache shares it with other requests. A Flow Data disposed while it is still processing gives its Element Data back once processing has finished. A Flow Data that is never disposed is collected as garbage in the usual way, and its Element Data goes back to no pool.

Read the values you need before you dispose of the Flow Data. Once it is disposed, it holds no Element Data, and a reference you kept to Element Data from a pool throws an error when you read it, whether or not another request has been given the same instance since. The pool hands each request a new reference to the instance it reuses, so a reference kept from an earlier request never reads another request's values.

A Flow Element of your own takes its Element Data from its pool with `pooledElementData`, giving a function that makes a new instance when the pool has none. An instance taken from the pool has no values and is open for writing.

```js
processInternal (flowData) {
  const data = this.pooledElementData(() => new ElementDataDictionary({
    flowElement: this,
    contents: {}
  }));
  data.contents = { starSign: 'Aries' };
  flowData.setElementData(data);
}
```

## Writing your own web integration

`Helpers` sets the headers of a client-side response for you. To write the response yourself, take these 2 from the Pipeline:

- `pipeline.evidenceKeyFilter` says which evidence the Pipeline accepts, for a cache key or an ETag.
- `pipeline.getVaryHeaders()` gives the names for the `Vary` header, whether or not the request had them.

## Setting a value in another element's data

A Flow Element can set a named Property in the Element Data of another. It lists the data keys of that data in its `sharedDataKeys` option, and calls `flowData.setValue(dataKey, name, value)` while it processes. The call returns true once the value is set, and false where no element has added data under the key. It throws an error where the element does not list the key, and where the element is a member of a parallel group. Keys and Property names are matched without regard to case. The element has to come after the one whose data it writes.

Building a Pipeline fixes the `dataKey` and `sharedDataKeys` of every element in it, so assigning either afterwards throws an error in strict mode. An engine whose data another element writes may not hold a results cache, because the cache would give the written value to other requests. The Pipeline refuses to build where it does, and a cache cannot be added to that engine afterwards.

## WKT in the JSON

The JSON Builder writes a Property that is WKT, such as `areas`, in two forms:

```json
{ "areas": "POINT(2 4)", "areaswkt": { "value": "POINT(2 4)" } }
```

Read the object, whose name is the Property's name and `wkt`. The text under the
name alone is deprecated.

## What is logged about an error

A log entry about an error a Flow Element throws is text. Each Flow Element of the Pipeline, in the order they were added, can change it with an `errorLogText(text, flowData, error, failed)` method, which gives the text to log. `failed` is the element the error is recorded for. The text stays as it was where the method throws or gives anything but a string.

A Flow Element that writes a log entry of its own about a request can call `flowData.textToLog(text, error, flowElement)`, which gives the text as each `errorLogText` method in turn changes it, with License Keys masked.

An `Error`, a plain object, or an array with a License Key parameter, such as `license=`, is recorded in `flowData.errors` as a copy with the parameter's value masked. An `Error` or a plain object with a message or a stack that can't be set, such as a frozen error's, is recorded as a copy too where an `errorLogText` method changes that text. Each `errorLogText` method changes the message and the stack of a copy. An object of any other kind is recorded as it is.

## Tests

To run tests you will need to install the `jest` library.

```
npm install jest --global
```

Then, navigate to the module directory and execute:

```
npm test
```

## Find out more

- [Build your own](https://51degrees.com/build-your-own?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.core&utm_term=find-out-more-build-your-own)
- [Pipeline API documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.core&utm_term=find-out-more-documentation)
- [Pipeline API examples](https://51degrees.com/documentation/_pipeline_api__examples__index.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.core&utm_term=find-out-more-examples)
- https://github.com/51Degrees/51degrees-node
