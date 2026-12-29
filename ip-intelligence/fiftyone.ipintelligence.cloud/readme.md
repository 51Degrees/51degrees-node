![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **Node IP Intelligence Cloud**

[Developer Documentation](https://51degrees.com/documentation/_ip_intelligence__quickstart.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=top "developer documentation")

## Introduction
This project contains 51Degrees IP Intelligence engines that can be used with the [Pipeline API](https://github.com/51Degrees/51degrees-node/tree/main/pipeline).

An alternative to MaxMind, IP2Location, IPinfo, DB-IP and Digital Element.

The Pipeline is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines)

## This package - fiftyone.ipintelligence.cloud

This package uses the 51Degrees cloud service to determine properties of the network, and location associated with an IP address.

A resource key is needed to use the cloud service. You can obtain one covering everything the examples display from the [51Degrees configuration page](https://51degrees.com/configure/hYzn3TV3?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=this-package-fiftyone-ipintelligence-cloud) with a paid subscription. A free key from [this link](https://51degrees.com/configure/Wkqxf3Bs?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=this-package-fiftyone-ipintelligence-cloud) populates only the Country, LocationConfidence, Ip and IpV6 properties.

It can be used like this:

```js
const IpIntelligenceCloudPipelineBuilder =
  require('fiftyone.ipintelligence.cloud').IpIntelligenceCloudPipelineBuilder;

const pipeline = new IpIntelligenceCloudPipelineBuilder({
  resourceKey: 'your-resource-key'
}).build();

const flowData = pipeline.createFlowData();
flowData.evidence.add('query.client-ip', '8.8.8.8');
flowData.process().then(function () {
  console.log(flowData.ip.registeredname.value);
});
```

`flowData.ip.getWeighted('registeredname')` gives the same property as a list of `value`, `weight`, and `rawWeight`. It works for every property. The cloud service only sends weights for some of them, and the one value of any other property has a weight of 1.

### Installation

To install, use NPM call:

```
npm install fiftyone.ipintelligence.cloud
```

## Find out more

- [IP Intelligence](https://51degrees.com/ip-intelligence?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=find-out-more-ip-intelligence)
- [IP Intelligence documentation](https://51degrees.com/documentation/_ip_intelligence__quickstart.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=find-out-more-documentation)
- [Getting started](https://51degrees.com/documentation/_ip_intelligence__quickstart.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=find-out-more-getting-started)
- [Pricing](https://51degrees.com/pricing?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud&utm_term=find-out-more-pricing)
- https://github.com/51Degrees/51degrees-node
