![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **51Degrees Pipeline Agent Signature**

[Developer Documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.agentsignature&utm_term=top "developer documentation")

## Introduction

The 51Degrees Pipeline API is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines)

## This package - fiftyone.pipeline.agentsignature

This package provides the agent signature `flow element`. It reads the IETF Web Bot Auth headers an automated agent sends when it signs its request, `Signature`, `Signature-Input` and `Signature-Agent`, checks the signature against the public key the agent publishes, and reports what the signature proves under its own element data key: the status, the reason, and the agent, key id, algorithm, created and expires times, nonce, purpose, and the name, product token and card address where the agent publishes a card.

Where a request carries a signature tagged `web-bot-auth`, the element sets `device.IsCrawler` true through the data it shares with the device detection element, whatever the outcome of checking the signature. For this to take effect the element must run in sequence after the device detection element, not in a parallel group with it. Where the pipeline has no device detection element the element still runs, reports, and adds no error.

The element verifies Ed25519, RSA-PSS with SHA-512, and ECDSA over the P-256 curve with SHA-256. It reads the request method, path and query from the `server.http-request` view that `Evidence.addFromRequest` builds, so a signature covering the request line is rebuilt from a real request.

Checking a signature needs outbound HTTPS, because the agent's keys are fetched from the key directory it names, at `/.well-known/http-message-signatures-directory`. The built-in client fetches a directory, an agent card, and a registry of cards only from an address the IANA IPv4 and IPv6 Special-Purpose Address Registries mark as globally reachable, and makes that check on the address the name resolves to, which is the address it connects to. A host that supplies its own client through `httpClient` is responsible for the same check, because the element cannot see inside another client's connection. Where this deployment cannot reach the keys, every signed request reports the `Unverified` status with the `DirectoryUnavailable` reason; configuring `reachabilityCheckUrl` logs at start up whether the keys can be reached.

## Options

```js
const { AgentSignatureElement } = require('fiftyone.pipeline.agentsignature');

const element = new AgentSignatureElement({
  trustForwardedEvidence: false,
  allowLegacySignatureAgent: true,
  allowInlineDirectory: false,
  reachabilityCheckUrl:
    'https://agent.example/.well-known/http-message-signatures-directory',
  registries: ['https://registry.example/agents']
});
```

`trustForwardedEvidence` reads the signature from the query evidence a trusted service moves there, and is off by default so a visitor cannot put a captured signature in the address bar. `allowLegacySignatureAgent` reads the bare quoted string form of the `Signature-Agent` header, and is on by default. `allowInlineDirectory` accepts a key set the request carries inline, and is off by default because the sender chooses it. `reachabilityCheckUrl` is an address fetched once at start up to log whether the keys can be reached. `registries` are addresses of registries of agent cards, each read only from a globally reachable HTTPS address. The periods and sizes of the directory cache, the clock skew, and the response limit can be set too; their defaults match the other 51Degrees packages. A host may supply its own HTTP client through `httpClient`, which is then responsible for refusing an address that is not globally reachable, as the built-in client does.

In a `51d.json` configuration the element is named by its module path, `fiftyone.pipeline.agentsignature/agentSignatureElement`, and the pipeline builds it with the settings above as its `elementParameters`.

## Installation

```
npm install fiftyone.pipeline.agentsignature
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

## Find out more

- [Build your own](https://51degrees.com/build-your-own?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.agentsignature&utm_term=find-out-more-build-your-own)
- [Pipeline API documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.agentsignature&utm_term=find-out-more-documentation)
- [Pipeline API examples](https://51degrees.com/documentation/_pipeline_api__examples__index.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.agentsignature&utm_term=find-out-more-examples)
- https://github.com/51Degrees/51degrees-node
