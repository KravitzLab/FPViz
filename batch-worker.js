'use strict';
for (const file of ['numerics.js', 'peak-qc-shared.js', 'engine.js', 'batch.js']) importScripts(file + self.location.search);
self.onmessage = async ({data}) => {
  try {
    const preview = data.export ? null : value => self.postMessage({preview: value});
    const result = await FPVizBatch.process(data, preview);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error.message || String(error)});
  }
};
