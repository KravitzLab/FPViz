'use strict';

// Use the same version of the numerical solver as the main page.
importScripts('numerics.js' + self.location.search);
self.onmessage = ({ data: { time, values, maximum, strategy } }) => {
  self.postMessage(self.FPVizNumerics.fitExponentialResult(time, values, maximum, strategy));
};
