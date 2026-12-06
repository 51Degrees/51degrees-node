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

const path = require('path');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const FiftyOneDegreesDeviceDetectionOnPremise = require51('fiftyone.devicedetection.onpremise');
const EngineBuilder = require51('fiftyone.devicedetection.onpremise').DeviceDetectionOnPremise;

const http = require('http');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
let server;

const DataFile = path.resolve(__dirname, '../../../cxx/data/device-detection/51Degrees-LiteV4.1.hash');

describe('deviceDetectionOnPremise', () => {
  // As data-updates.md says at specifications d79bbe3b, lines 114 to 116
  // and 399, a license key is needed
  // only by polling (autoUpdate) and the update on start-up, which
  // download from the Distributor. When one of them is on with no key it
  // is turned off with a warning naming it, and the engine still builds.
  // The file system watcher needs no key.
  const registered = (engine) => {
    let config;
    engine.registrationCallbacks[0]({
      dataFileUpdateService: {
        registerDataFile: (dataFileConfig) => { config = dataFileConfig; }
      }
    });
    return config;
  };

  test.each([undefined, null, ''])(
    'No license key (%p) is needed when nothing downloads', (key) => {
      const engine = new EngineBuilder({
        dataFilePath: DataFile,
        licenceKeys: key,
        autoUpdate: false,
        updateOnStart: false,
        fileSystemWatcher: true
      });
      const config = registered(engine);
      expect(config.autoUpdate).toBe(false);
      expect(config.updateOnStart).toBe(false);
      expect(config.fileSystemWatcher).toBe(true);
    });

  test('No license key is needed with the engine defaults', () => {
    expect(() => new EngineBuilder({ dataFilePath: DataFile }))
      .not.toThrow();
  });

  test.each([
    [undefined, { autoUpdate: true }, /\(autoUpdate\)/],
    [null, { autoUpdate: true }, /\(autoUpdate\)/],
    ['', { autoUpdate: true }, /\(autoUpdate\)/],
    ['', { updateOnStart: true }, /\(updateOnStart\)/],
    ['', { autoUpdate: true, updateOnStart: true },
      /\(autoUpdate, updateOnStart\)/]
  ])('License key %p with %p turns the option off with a warning',
    (key, options, named) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const config = registered(new EngineBuilder({
          dataFilePath: DataFile,
          licenceKeys: key,
          ...options
        }));
        expect(config.autoUpdate).toBe(false);
        expect(config.updateOnStart).toBe(false);
        const warnings = warn.mock.calls.map((call) => String(call[0]))
          .filter((text) => /require a license key/.test(text));
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toMatch(named);
        expect(warnings[0]).toMatch(/turned off/);
        expect(warnings[0]).toMatch(/to false/);
      } finally {
        warn.mockRestore();
      }
    });

  test('No warning when an unset autoUpdate is turned off with no key',
    () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const config = registered(new EngineBuilder({ dataFilePath: DataFile }));
        expect(config.autoUpdate).toBe(false);
        expect(warn.mock.calls.map((call) => String(call[0]))
          .filter((text) => /require a license key/.test(text)))
          .toHaveLength(0);
      } finally {
        warn.mockRestore();
      }
    });

  test('An unset autoUpdate is left to the data file default with a key',
    () => {
      const config = registered(new EngineBuilder({
        dataFilePath: DataFile,
        licenceKeys: 'ABCDEFGHIJ'
      }));
      expect(config.autoUpdate).toBe(true);
    });

  test('The pipeline builder builds with its default autoUpdate and no key',
    () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
          .DeviceDetectionOnPremisePipelineBuilder({ dataFile: DataFile })
          .build();
        expect(pipeline.getElement('device')).toBeDefined();
        expect(warn.mock.calls.map((call) => String(call[0]))
          .some((text) => /\(autoUpdate\)/.test(text))).toBe(true);
      } finally {
        warn.mockRestore();
      }
    });

  test('The pipeline builder needs no key with autoUpdate off', () => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    expect(pipeline.getElement('device')).toBeDefined();
  });

  test('An update URL other than the Distributor needs no key', () => {
    const engine = new EngineBuilder({
      dataFilePath: DataFile,
      dataUpdateUrl: 'https://updates.example.com/data.hash',
      autoUpdate: true
    });
    expect(registered(engine).autoUpdate).toBe(true);
  });

  // An empty license key with nothing that downloads builds, with
  // automatic update and update on start-up off.
  test('License key can be empty', done => {
    const engine = new EngineBuilder({
      dataFilePath: DataFile,
      licenceKeys: ''
    });

    const fakePipeline = {
      dataFileUpdateService: {
        registerDataFile: function (dataFileConfig) {
          expect(dataFileConfig.autoUpdate).toBe(false);
          expect(dataFileConfig.updateOnStart).toBe(false);
        }
      }
    };
    engine.registrationCallbacks[0](fakePipeline);

    done();
  });

  // Check that the license key is passed through correctly
  // if it is set.
  test('License key set', done => {
    const engine = new EngineBuilder({
      dataFilePath: DataFile,
      licenceKeys: 'ABC',
      autoUpdate: true,
      updateOnStart: true
    });

    const fakePipeline = {
      dataFileUpdateService: {
        registerDataFile: function (dataFileConfig) {
          expect(dataFileConfig.autoUpdate).toBe(true);
          expect(dataFileConfig.updateOnStart).toBe(true);
          expect(dataFileConfig.updateURLParams.licenseKeys).toBe('ABC');
        }
      }
    };
    engine.registrationCallbacks[0](fakePipeline);

    done();
  });

  // Check that if no evidence is provided for device
  // detection engine, accessing a valid property will
  // return HasValue=false and a correct error message
  test('No evidence error message', done => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        performanceProfile: 'MaxPerformance',
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    const flowData = pipeline.createFlowData();

    flowData.process().then(function () {
      const ismobile = flowData.device.ismobile;
      expect(ismobile.hasValue).toBe(false);
      expect(ismobile.noValueMessage.indexOf('The evidence required to ' +
        'determine this property was not supplied. The most common evidence ' +
        'passed to this engine is \'header.user-agent\'.') !== -1).toBe(true);

      done();
    });
  });

  // Check that setting cache for on-premise engine will
  // throw exception
  test('No cache support for on-premise engine builder', done => {
    try {
      const engine = new EngineBuilder({
        dataFilePath: DataFile,
        cache: 100
      });
      console.log(engine); // to prevent linter error
    } catch (err) {
      expect(err.message.indexOf('cache cannot be configured') !== -1).toBe(true);

      done();
    }
  });

  // Check that setting cache for on-premise engine builder will
  // throw exception
  test('No cache support for on-premise engine', done => {
    try {
      new FiftyOneDegreesDeviceDetectionOnPremise
        .DeviceDetectionOnPremisePipelineBuilder({
          dataFile: DataFile,
          cacheSize: 100
        }).build();
    } catch (err) {
      expect(err.message.indexOf('cache cannot be configured') !== -1).toBe(true);

      done();
    }
  });

  // Check if components are set correctly
  test('Components for on-premise engine', done => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    const device = pipeline.getElement('device');
    // The number of components can change when the data file is rebuilt, so
    // check the shape, not the count: there are components, each property sits
    // under its own component, and the Metrics component is present.
    expect(Object.entries(device.components).length).toBeGreaterThan(0);
    let metricsComponent = false;
    for (const component of Object.values(device.components)) {
      const properties = component.getProperties();
      for (const property of properties) {
        if (property.name.toLowerCase() !== 'deviceid') {
          expect(property.component.name).toBe(component.name);
        }
      }

      if (component.name.toLowerCase() === 'metrics') {
        metricsComponent = true;
      }
    }
    expect(metricsComponent).toBe(true);
    done();
  });

  // Check if properties are set correctly
  test('Properties for on-premise engine', done => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    const device = pipeline.getElement('device');
    expect(Object.entries(device.properties).length).toBeGreaterThan(0);
    done();
  });

  // Check that setting cache for on-premise engine builder will
  // throw exception
  test('profiles for on-premise engine', done => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    const device = pipeline.getElement('device');
    const profiles = device.profiles();
    let count = 0;
    while (profiles.next() !== undefined && count < 20) {
      count++;
    }

    expect(count).toBe(20);
    done();
  });

  test('key filter has GHEV and SUA keys', done => {
    const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise
      .DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        autoUpdate: false
      }).build();
    const deviceKeyFilter = pipeline.getElement('device').evidenceKeyFilter.list;

    // check that the key filter contains keys for GHEV and SUA
    expect(deviceKeyFilter).toContain('query.51d_gethighentropyvalues');
    expect(deviceKeyFilter).toContain('cookie.51d_gethighentropyvalues');
    expect(deviceKeyFilter).toContain('query.51d_structureduseragent');
    expect(deviceKeyFilter).toContain('cookie.51d_structureduseragent');

    done();
  });

  // Disabled during polling process of autoupdate, for now there is no option to manually close request from pipeline

  // Check if dataUpdateUrl property are set correctly
  // Check if dataUpdateVerifyMd5 property works as expected - default value = true
  // Check if dataUpdateUseUrlFormatter property does not append query params to update url - default value = true

  // test('Properties for on-premise engine - Data File Update', done => {
  //   const DataFileOutput = path.resolve(__dirname, '../../../cxx/data/device-detection/51Degrees-LiteV4.1.gz');
  //
  //   let requestReceived = false;
  //   let requestUrl = '';
  //   const PORT = 8080;
  //
  //   server = http.createServer((req, res) => {
  //     requestReceived = !!req;
  //     requestUrl = req.url;
  //     if(requestUrl === '/update'){
  //       const md5sum = crypto.createHash('md5');
  //       const LiteDataFileStream = fs.createReadStream(DataFile);
  //       const writeStream = fs.createWriteStream(DataFileOutput);
  //       const gzip = zlib.createGzip();
  //
  //       LiteDataFileStream.pipe(gzip).pipe(writeStream);
  //
  //       writeStream.on('finish', () => {
  //         const DataFileOutputStream = fs.createReadStream(DataFileOutput);
  //         DataFileOutputStream.on('data', (data) => {
  //           md5sum.update(data);
  //         });
  //         DataFileOutputStream.on('end', () => {
  //           const md5Hash = md5sum.digest('hex');
  //           res.writeHead(200, {
  //             'Content-Type': 'application/octet-stream',
  //             // 'Content-MD5': md5Hash
  //           });
  //           const data = fs.readFileSync(DataFileOutput);
  //           res.write(data);
  //           res.end();
  //           // Checking that server receives request
  //           expect(requestReceived).toBe(true);
  //           expect(requestUrl).toBe('/update');
  //           server.close();
  //           done();
  //         });
  //       });
  //     }
  //   }).listen(PORT);
  //   const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise.DeviceDetectionOnPremisePipelineBuilder({
  //     dataFile: DataFile,
  //     updateOnStart: true,
  //     autoUpdate: false,
  //     dataUpdateUrl: `http://localhost:${PORT}/update`,
  //     dataUpdateVerifyMd5: false,
  //     dataUpdateUseUrlFormatter: false
  //   }).build();
  //
  // }, 20000);
  //
  // test('Properties for on-premise engine - Data File Update - 404 Status Code', done => {
  //   let requestCounter = 0;
  //   const PORT = 3000;
  //
  //   const server = http.createServer((req, res) => {
  //     if(req.url === '/update-error') {
  //       requestCounter++;
  //       res.writeHead(404);
  //       res.end();
  //     }
  //   }).listen(PORT);
  //
  //
  //   let pipeline = new FiftyOneDegreesDeviceDetectionOnPremise.DeviceDetectionOnPremisePipelineBuilder({
  //     dataFile: DataFile,
  //     updateOnStart: true,
  //     autoUpdate: false,
  //     dataUpdateUrl: `http://localhost:${PORT}/update-error`,
  //     dataUpdateVerifyMd5: false,
  //     dataUpdateUseUrlFormatter: false
  //   }).build()
  //
  //
  //
  //   pipeline.on("error", err => {
  //     expect(err.indexOf('404')!== -1).toBe(true);
  //   })
  //
  //   setTimeout(() => {
  //     expect(requestCounter).toBe(1);
  //     server.close();
  //     done();
  //   }, 1000)
  //
  // }, 20000);

  test('Temporary files clean up - OnUpdate', done => {
    // A copy of the free Lite data file, which the update replaces with the
    // same file served gzipped by the server below.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-clean-up-'));
    const DataFileOutput = path.join(folder, '51Degrees-LiteV4.1.hash.gz');
    const DataFileCopy = path.join(folder, '51Degrees-LiteV4.1.hash');
    fs.copyFileSync(DataFile, DataFileCopy);
    const tempDir = './tests/tmp';

    fs.mkdir(tempDir, { recursive: true }, (err) => {
      if (err) return console.error(err);

      server = http.createServer((req, res) => {
        if (req.url === '/temp') {
          const LiteDataFileStream = fs.createReadStream(DataFileCopy);
          const writeStream = fs.createWriteStream(DataFileOutput);
          const gzip = zlib.createGzip();

          LiteDataFileStream.pipe(gzip).pipe(writeStream);
          writeStream.on('finish', () => {
            const DataFileOutputStream = fs.createReadStream(DataFileOutput);
            DataFileOutputStream.on('end', () => {
              res.writeHead(200, {
                'Content-Type': 'application/octet-stream'
              });
              const data = fs.readFileSync(DataFileOutput);
              res.write(data);
              res.end();
            });
          });

          // Ensure that we updated file and handled requests
          setTimeout(() => {
            fs.readdir('./tests/tmp', (err, files) => {
              if (err) {
                console.error('Error reading the directory:', err);
                done();
                return;
              }
              // Filter files that contain '_done' in their names
              const doneFiles = files.filter(file => file.includes('_done'));
              expect(doneFiles.length).toBe(0);
              server.close();
              fs.rmSync(folder, { recursive: true, force: true });
              done();
            });
          }, 5000);
        }
      });

      // The Pipeline is built once the server is listening, so the update
      // made on start is not refused. The server takes a port the system
      // gives on the IPv4 loopback, which the update address names, so no
      // other service on a fixed port can take the request.
      server.listen(0, '127.0.0.1', () => {
        const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise.DeviceDetectionOnPremisePipelineBuilder({
          dataFile: DataFileCopy,
          updateOnStart: true,
          autoUpdate: false,
          dataUpdateUrl: `http://127.0.0.1:${server.address().port}/temp`,
          dataUpdateVerifyMd5: false,
          dataUpdateUseUrlFormatter: false,
          createTempDataCopy: true,
          // The test is not about the file system watcher, and it removes
          // its folder at the end, which a watcher reports as an error.
          fileSystemWatcher: false,
          tempDataDir: tempDir
        }).build();
        pipeline.on('error', console.error);
        pipeline.on('info', console.info);
      });
    });
  }, 20000);

  // Engine should be initialized with a valid data file even if updateOnStart is set to true
  // and the server responds with a 304 status code (AUTO_UPDATE_NOT_NEEDED)
  test('Initialise engine with updateOnStart and 304 status code', done => {
    let requestsMade = 0;

    const tempDataDir = path.join(__dirname, 'tmp');
    fs.mkdirSync(tempDataDir, { recursive: true });

    server = http.createServer((req, res) => {
      requestsMade++;
      res.writeHead(304);
      res.end();
    });

    // As above, the Pipeline is built once the server is listening, on a
    // port the system gives on the IPv4 loopback. The free Lite data file
    // is the valid data file, and a 304 leaves it unchanged.
    server.listen(0, '127.0.0.1', () => {
      const pipeline = new FiftyOneDegreesDeviceDetectionOnPremise.DeviceDetectionOnPremisePipelineBuilder({
        dataFile: DataFile,
        updateOnStart: true,
        autoUpdate: true,
        dataUpdateUrl: `http://127.0.0.1:${server.address().port}/temp`,
        dataUpdateVerifyMd5: false,
        dataUpdateUseUrlFormatter: false,
        createTempDataCopy: true,
        // The test is not about the file system watcher.
        fileSystemWatcher: false,
        tempDataDir
      }).build();

      pipeline.on('error', console.error);
      pipeline.on('info', console.info);

      const tryForRequestInterval = setInterval(() => {
        if (requestsMade > 0) {
          clearInterval(tryForRequestInterval);
          setTimeout(() => {
            expect(pipeline.flowElements.device.engine).toBeDefined();
            done();
          }, 200);
        }
      }, 100);
    });
  }, 10000);
});

afterEach(() => {
  if (server && !server.closed) {
    server.close();
  }
});
