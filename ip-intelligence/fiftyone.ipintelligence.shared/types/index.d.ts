export let errorMessages: {
    evidenceNotFound: string;
    badDataUnsupportedVersion: string;
    badDataIncorrectFormat: string;
};
export let testConstants: {
    envVars: {
        resourceKeyBespokeVariable: string;
    };
    ipAddresses: {
        switzerlandIpv4: string;
        belgiumIpv4: string;
        austriaIpv4: string;
        googleIpv4: string;
        documentationIpv6: string;
        invalidIp: string;
    };
};
export let keyUtils: {
    getResourceKey: (name: string) => string;
    missingResourceKeyMessage: (name: string, products: string | Array<string>, asksFor: string, plural?: boolean) => string;
    missingFromAnswerMessage: (thing: string, reason: string, product: string) => string;
    requireProduct: (cloudRequestEngine: object, product: string) => Promise<void>;
    isInvalidKey: (keyValue: string) => boolean;
};
export let exampleOutput: typeof import("./lib/exampleOutput");
export let exampleConstants: {
    defaultEvidenceValues: Map<string, string>[];
    fileNames: {
        enterpriseDataFileName: string;
        liteDataFileName: string;
        evidenceFileName: string;
    };
};
export let optionsExtension: typeof import("./lib/optionsExtension");
export let dataExtension: typeof import("./lib/dataExtension");
