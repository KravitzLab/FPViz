'use strict';

// Use the same version of the numerical solver as the main page.
importScripts('numerics.js' + self.location.search);
self.onmessage = ({ data: { time, values, maximum } }) => {
  self.postMessage(self.FPVizNumerics.fitExponential(time, values, maximum));
};
