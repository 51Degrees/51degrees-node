![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **51Degrees Pipeline Agent Signature**

[Developer Documentation](https://51degrees.com/documentation/_pipeline_api__concepts__pipeline_basics.html?utm_source=npm&utm_medium=package&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.agentsignature&utm_term=top "developer documentation")

## Introduction

The 51Degrees Pipeline API is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines)

## This package - fiftyone.pipeline.agentsignature

This package provides the agent signature `flow element`. It reads the IETF Web Bot Auth headers an automated agent sends when it signs its request, `Signature`, `Signature-Input` and `Signature-Agent`, checks the signature against the public key the agent publishes, and reports what the signature proves under its own element data key: the status, the reason, and the agent, key id, algorithm, created and expires times, nonce, purpose, and the name, product token and card address where the agent publishes a card. The created and expires times are `Date` values. A property with no value carries a message that says why in `noValueMessage`.

The element gives only its own properties. It changes no other element's data, so `device.IsCrawler` is as Device Detection gives it. The element can go anywhere in the Pipeline, with or without Device Detection.

The element verifies Ed25519, RSA-PSS with SHA-512, and ECDSA over the P-256 curve with SHA-256. An RSA key must have from 2,048 to 8,192 bits, and an odd public exponent from 3 to 2,147,483,647, written in no more than 4 bytes. It reads the request method, path, and query from the `server.http-request` view that `Evidence.addFromRequest` builds, so a signature covering them is rebuilt from a real request.

Checking a signature needs outbound HTTPS, because the agent's keys are fetched from the key directory it names, at `/.well-known/http-message-signatures-directory`. The built-in client fetches a directory, an agent card, and a registry of cards only from an address the IANA IPv4 and IPv6 Special-Purpose Address Registries mark as globally reachable, and makes that check on the address the name resolves to, which is the address it connects to. It asks the name servers the machine is set up with, and doesn't read the machine's hosts file or complete a short name from its search list. Where a name resolves to more than one such address, the client tries IPv4 and IPv6 addresses in turn, an IPv4 one first, up to eight of them. Each has an equal share of the time left among the addresses still to try, in which to connect. The whole fetch still ends at `fetchTimeout`. A host that supplies its own client through `httpClient` is responsible for the same check, because the element cannot see inside another client's connection. Where this deployment cannot reach the keys, every signed request reports the `Unverified` status with the `DirectoryUnavailable` reason; configuring `reachabilityCheckUrl` logs at start up whether the keys can be reached. A key directory, agent card, or registry that cannot be read is logged with the reason. Each address is logged as a warning once an hour for each kind of document fetched from it, which is a key directory, a JWKS, or an agent card, for the first 1,000 in the hour, and as a debug message after that. The agent cards the registries list have 1,000 warnings an hour of their own, and the read of a registry ends with one warning that says how many of its cards could not be read, if any. A read that ends early, because your client never ended a fetch, has a warning with the address of the registry. An address the element does not try to fetch, because it may not be fetched, the time for the fetch is up, or too many fetches have started, is logged as a debug message only. So is a fetch whose place another took, and a key set sent in a `data:` URI that cannot be read. A registry itself is always logged as a warning when it cannot be read, as its address is one you configured. With a client given as `httpClient`, a name that resolves to an address that may not be fetched is logged as a warning, because the element cannot tell it from another failure. Each element of the pipeline can change the address, the reason, and the key id in a line about a key directory, an agent card, or a key id with its `errorLogText` method. A `CloudRequestEngine` leaves its License Key, the sealed Human Confidence result, and the transaction out of them. An address in the log is cut to 200 characters, and a quote mark or a character that does not print is written as an escape. A signature made with a shared secret, which the protocol forbids, is logged as a warning once an hour for each key id, for the first 1,000 key ids in the hour, and as a debug message after that. Each of these hours starts with the first warning in it. An error a listener of the pipeline's log throws while it is called with a line from this element is dropped, so a fetch carries on, and any other pipeline the element is in still gets the line. A promise the listener returns is not waited for, so an `async` listener has to catch its own errors, as Node.js treats a rejection nothing handles as an error of the process.

## Options

```js
const { AgentSignatureElement } = require('fiftyone.pipeline.agentsignature');

const element = new AgentSignatureElement({
  trustForwardedEvidence: false,
  fixedScheme: 'https',
  allowLegacySignatureAgent: true,
  allowInlineDirectory: false,
  reachabilityCheckUrl:
    'https://agent.example/.well-known/http-message-signatures-directory',
  registries: ['https://registry.example/agents']
});
```

`trustForwardedEvidence` reads the signature from the query evidence a trusted service moves there, and the scheme from the headers of the gateway in front. It is off by default so a visitor cannot put a captured signature in the address bar. Turn it on only in a service that receives forwarded evidence and that no browser can reach. With it off, a request without signature headers whose query evidence holds a Web Bot Auth signature is `Unverified` with the `ForwardedNotTrusted` reason. That signature is not checked, and says nothing about the sender. `allowLegacySignatureAgent` reads the bare quoted string form of the `Signature-Agent` header, and is on by default. `allowInlineDirectory` accepts a key set the request carries inline, and is off by default because the sender chooses it. `reachabilityCheckUrl` is an address fetched once at start up to log whether the keys can be reached. `registries` are addresses of registries of agent cards, each read only from a globally reachable HTTPS address. Each registry is read in the background with the cards it lists, and is kept for an hour. After that, the next signature that names a key directory or a `jwks_uri` starts a new read, so nothing is fetched on a quiet site. Each registry and card has a `fetchTimeout` of its own, and is tried again only when its registry is next read. A card is used for an hour from its own fetch. Where two cards name the same keys, the first one listed is used, and the first registry you gave that has one. If a card can't be read, only the name, product token, and card address are affected. The log gives the address of a registry, and of a card it lists, without its query and fragment. A host may supply its own HTTP client through `httpClient`, which is then responsible for refusing an address that is not globally reachable, as the built-in client does. The `signal` your client is given is aborted when its fetch is ended, so pass it on to your request where you can.

`fixedScheme` is the scheme every request to the site has, `http` or `https`, and is not set by default. Any other value throws a `RangeError`.

The scheme of a request settles `@scheme`, `@target-uri`, and which port `@authority` leaves out. The element takes the first of these:

1. `fixedScheme`, where it is set.
2. With `trustForwardedEvidence` on, the scheme the gateway's headers give. These are `X-Origin-Proto`, the last value of `X-Forwarded-Proto`, and the `proto` of the last element of `Forwarded`. A `Forwarded` whose last element has no `proto` is passed over. The scheme is not known where two headers differ, or where one is empty, cannot be parsed, or gives anything but `http` or `https`. A list in `X-Origin-Proto` is such a value. For each of these headers, the gateway has to set it on every request or remove the one the sender gave.
3. `server.request-scheme`, being the scheme of the connection the server took the request on.
4. `header.protocol`, for evidence added without `server.request-scheme` and without any of those three headers.

Where the source that is read gives anything but `http` or `https`, the scheme is not known and no later source is read.

A site behind a gateway that takes HTTPS and passes requests on over HTTP needs `fixedScheme`. Where the scheme is not known, a signature that needs it is `Unverified` with the `ComponentUnavailable` reason. The scheme of a signature read from the query evidence is always `query.protocol`.

Without a fixed scheme, `server.request-scheme` and those three headers are part of the `ETag` of a client-side response. They are not in the list of accepted evidence. `Vary` names the three headers only where `trustForwardedEvidence` is on.

These periods and sizes can be set too. A period is a number of milliseconds from 0 to a year, and a size is at least 1, or at least 262,144 (256 KB) for `maxCacheBytes`. Building the element with any other value throws a `RangeError`.

| Option | Default | What it sets |
|---|---|---|
| `cacheSize` | 1,000 | The most key directories held. To make room, addresses that have given no keys are dropped first, down to a quarter of this. After them, a site with more than an eighth gives up one of its own, and then it's the directory used least recently. |
| `maxCacheBytes` | 33,554,432 (32 MB) | The most bytes the key directories held may take in all. Each is counted from the keys and text it holds once read, which can take more than the document did. Each fetch that is running counts as `maxResponseBytes`, up to half of this for them all. Directories are dropped to make room in the order `cacheSize` gives. One that takes more than half of this on its own is used for the request and not kept, so the next request fetches it again. `cacheSize` applies as well. |
| `cacheLifetime` | 86,400,000 (24 hours) | How long a directory is used before it is fetched again. A response that asks for less with `max-age` gets less. A directory past this answers while a fresh copy is fetched, until it is two lifetimes old. |
| `negativeCacheLifetime` | 300,000 (five minutes) | How long a failed fetch is remembered. A failed fetch is held in the cache as a directory is, so it can be dropped sooner to keep within `cacheSize` and `maxCacheBytes`. |
| `waitBudget` | 350 | The longest one request waits for keys and cards in all. More than 2,147,483,647 (about 24.8 days) counts as that. |
| `fetchTimeout` | 5,000 | The longest one fetch may take. More than 2,147,483,647 (about 24.8 days) counts as that. |
| `maxFetches` | 256 | The most fetches of keys that run at once. |
| `maxFetchesPerSecond` | 128 | The most fetches of keys that start in a second, once `maxFetches` of them have started. |
| `clockSkew` | 60,000 | How far the created and expires times may be from this machine's clock. |
| `maxLifetime` | 0 | The longest a signature may be valid for, where 0 sets no limit. |
| `maxResponseBytes` | 262,144 | The longest directory, card, or registry read, in bytes. |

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
